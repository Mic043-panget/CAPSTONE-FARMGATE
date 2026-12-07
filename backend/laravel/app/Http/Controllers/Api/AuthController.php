<?php

namespace App\Http\Controllers\Api;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Http\Controllers\Controller;
use App\Models\LoginHistory;
use App\Models\User;
use App\Rules\ValidFarmgateImage;
use App\Services\ImageUploadService;
use App\Services\OrientalMindoroAddressService;
use App\Services\PhoneVerificationException;
use App\Services\SellerRegistrationPhoneVerificationService;
use App\Services\SystemSettingsService;
use App\Support\PhilippinePhoneNumber;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password as PasswordRule;
use Illuminate\Validation\ValidationException;
use Laravel\Socialite\Facades\Socialite;
use Symfony\Component\HttpFoundation\RedirectResponse;

class AuthController extends Controller
{
    private const PRODUCTION_FRONTEND_URLS = [
        'farmgates.site' => 'https://farmgates.site',
        'www.farmgates.site' => 'https://www.farmgates.site',
    ];

    public function register(
        Request $request,
        SystemSettingsService $settings,
        SellerRegistrationPhoneVerificationService $phoneVerification,
        OrientalMindoroAddressService $addresses,
    ): JsonResponse
    {
        abort_unless($settings->getBoolean('account_registration_enabled'), 403, 'Account registration is currently disabled.');
        $requestedRole = $request->input('role', Role::BUYER->value);
        abort_unless($requestedRole === Role::BUYER->value ? $settings->getBoolean('buyer_registration_enabled') : $settings->getBoolean('seller_registration_enabled'), 403, 'This account type is currently unavailable.');
        $rules = [
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'string', 'email', 'max:255', 'unique:users,email'],
            'password' => ['required', 'string', 'min:'.$settings->getInt('minimum_password_length'), 'confirmed'],
            'phone_number' => [Rule::requiredIf($requestedRole !== Role::SELLER->value), 'nullable', 'string', 'max:30'],
            'role' => ['sometimes', Rule::in([Role::BUYER->value, Role::SELLER->value])],
            'phone_verification_token' => ['nullable', 'string', 'size:64'],
        ];
        if ($requestedRole === Role::SELLER->value) {
            $rules += [
                'municipality_code' => ['required', 'string', 'max:20'],
                'barangay_code' => ['required', 'string', 'max:20'],
                'street_address' => ['nullable', 'string', 'max:255'],
                'terms_accepted' => ['required', 'accepted'],
            ];
        }
        $validated = $request->validate($rules);
        $phoneNumber = filled($validated['phone_number'] ?? null)
            ? PhilippinePhoneNumber::normalize($validated['phone_number'])
            : null;
        if (filled($validated['phone_number'] ?? null) && ! $phoneNumber) {
            throw ValidationException::withMessages([
                'phone_number' => 'Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).',
            ]);
        }
        $validated['phone_number'] = $phoneNumber;

        $address = null;
        if (($validated['role'] ?? Role::BUYER->value) === Role::SELLER->value) {
            $address = $addresses->validAddress(
                $validated['municipality_code'],
                $validated['barangay_code'],
            );
            if (! $address) {
                throw ValidationException::withMessages([
                    'barangay_code' => 'Select a barangay belonging to the selected Oriental Mindoro municipality.',
                ]);
            }
            if ($phoneNumber && blank($validated['phone_verification_token'] ?? null)) {
                throw ValidationException::withMessages([
                    'phone_verification_token' => 'Verify your phone number before creating a seller account.',
                ]);
            }
        }

        try {
            $user = DB::transaction(function () use ($validated, $phoneVerification, $address, $request): User {
                $role = Role::tryFrom($validated['role'] ?? Role::BUYER->value) ?? Role::BUYER;
                $phoneVerifiedAt = null;
                if ($role === Role::SELLER && $validated['phone_number']) {
                    $phoneVerifiedAt = $phoneVerification->consumeVerifiedRegistration(
                        $validated['phone_number'],
                        $validated['phone_verification_token'],
                    );
                }

                $user = User::create([
                    'name' => $validated['name'],
                    'email' => $validated['email'],
                    'password' => $validated['password'],
                    'password_set_at' => now(),
                    'phone_number' => $validated['phone_number'],
                    'role' => $role,
                ]);

                if ($role === Role::SELLER) {
                    $user->forceFill([
                        'phone_verified_at' => $phoneVerifiedAt,
                        'requires_verification_for_publication' => true,
                    ])->save();
                    $user->sellerProfile()->create([
                        'phone' => $validated['phone_number'],
                        'address' => $this->sellerAddress($validated['street_address'] ?? null, $address),
                        'pickup_province' => 'Oriental Mindoro',
                        'pickup_city_municipality' => $address['municipality']['name'],
                        'pickup_barangay' => $address['barangay']['name'],
                    ]);
                    $this->recordSellerTermsAcceptance($user, $request);
                }

                return $user;
            });
        } catch (PhoneVerificationException $exception) {
            return response()->json([
                'message' => $exception->getMessage(),
                'errors' => ['phone_verification_token' => [$exception->getMessage()]],
            ], $exception->httpStatus);
        }

        Auth::guard('web')->login($user);
        $request->session()->regenerate();
        $user->sendEmailVerificationNotification();

        return response()->json(['user' => $this->userPayload($user)], 201);
    }

    public function login(Request $request, SystemSettingsService $settings): JsonResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
            'remember' => ['sometimes', 'boolean'],
            'workspace' => ['sometimes', Rule::in([Role::BUYER->value, Role::SELLER->value, Role::RIDER->value])],
        ]);

        $user = User::query()->where('email', $credentials['email'])->first();
        $maxAttempts = max(1, $settings->getInt('maximum_login_attempts'));
        $lockoutMinutes = max(1, $settings->getInt('account_lockout_minutes'));

        if ($user) {
            $recentFailures = $user->loginHistory()
                ->where('was_successful', false)
                ->where('created_at', '>=', now()->subMinutes($lockoutMinutes))
                ->count();

            if ($recentFailures >= $maxAttempts) {
                abort(429, 'This account is temporarily locked due to repeated failed login attempts.');
            }
        }

        if (! Auth::guard('web')->attempt([
            'email' => $credentials['email'],
            'password' => $credentials['password'],
        ], $credentials['remember'] ?? false)) {
            $this->recordLogin($user, $credentials['email'], $request, false);

            return response()->json(['message' => 'The provided credentials are incorrect.'], 422);
        }

        $authenticatedUser = Auth::guard('web')->user();
        abort_unless($authenticatedUser instanceof User, 401);
        $this->recordLogin($authenticatedUser, $credentials['email'], $request, true);

        if (
            isset($credentials['workspace'])
            && $authenticatedUser->role !== Role::ADMIN
            && $authenticatedUser->role->value !== $credentials['workspace']
        ) {
            return $this->rejectAuthenticatedLogin($request, 'This account does not have access to the selected workspace. Sign in with an account for that role.');
        }

        if ($authenticatedUser->role !== Role::ADMIN) {
            if ($settings->getBoolean('email_verification_required') && ! $authenticatedUser->hasVerifiedEmail()) {
                return $this->rejectAuthenticatedLogin($request, 'Verify your email address before signing in.');
            }

            if ($settings->getBoolean('phone_verification_required') && filled($authenticatedUser->phone_number) && $authenticatedUser->phone_verified_at === null) {
                return $this->rejectAuthenticatedLogin($request, 'Verify your mobile number before signing in.');
            }
        }

        $request->session()->regenerate();

        return response()->json(['user' => $this->userPayload($authenticatedUser)]);
    }

    private function rejectAuthenticatedLogin(Request $request, string $message): JsonResponse
    {
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->json(['message' => $message], 403);
    }

    public function redirectToGoogle(Request $request): RedirectResponse
    {
        if (! $this->googleIsConfigured()) {
            return $this->frontendOAuthRedirect($request, 'unconfigured');
        }

        $requestedRole = $request->validate([
            'role' => ['sometimes', Rule::in([Role::BUYER->value, Role::SELLER->value])],
        ])['role'] ?? Role::BUYER->value;
        $request->session()->forget('google_seller_registration');
        $request->session()->put('google_auth_requested_role', $requestedRole);
        config(['services.google.redirect' => $this->googleCallbackUrl($request)]);

        return Socialite::driver('google')->redirect();
    }

    public function handleGoogleCallback(Request $request): RedirectResponse
    {
        if (! $this->googleIsConfigured()) {
            return $this->frontendOAuthRedirect($request, 'unconfigured');
        }

        config(['services.google.redirect' => $this->googleCallbackUrl($request)]);

        try {
            $googleUser = Socialite::driver('google')->user();
        } catch (\Throwable $exception) {
            report($exception);

            return $this->frontendOAuthRedirect($request, 'failed');
        }

        $requestedRole = $request->session()->pull('google_auth_requested_role', Role::BUYER->value);
        $googleId = $googleUser->getId();
        $email = strtolower(trim((string) $googleUser->getEmail()));
        $emailVerified = ($googleUser->user['email_verified'] ?? $googleUser->user['verified_email'] ?? false) === true;
        if (! $googleId || ! filter_var($email, FILTER_VALIDATE_EMAIL) || ! $emailVerified) {
            return $this->frontendOAuthRedirect($request, 'unverified', $requestedRole);
        }

        $result = DB::transaction(function () use ($googleId, $email, $googleUser, $requestedRole): array {
            $linkedUser = User::withTrashed()->where('google_id', $googleId)->first();
            $emailUser = User::withTrashed()->where('email', $email)->first();

            if ($linkedUser?->trashed() || $emailUser?->trashed()) {
                return ['status' => 'conflict'];
            }

            if ($linkedUser && $emailUser && $linkedUser->id !== $emailUser->id) {
                return ['status' => 'conflict'];
            }

            if ($linkedUser) {
                if ($linkedUser->role->value !== $requestedRole) {
                    return ['status' => 'role-mismatch'];
                }
                if (! $linkedUser->email_verified_at) {
                    $linkedUser->forceFill(['email_verified_at' => now()])->save();
                }

                if ($requestedRole === Role::SELLER->value) {
                    $profile = $linkedUser->sellerProfile;
                    if (
                        $linkedUser->password_set_at === null
                        || ! $profile
                        || blank($profile->pickup_city_municipality)
                        || blank($profile->pickup_barangay)
                        || $profile->pickup_province !== 'Oriental Mindoro'
                    ) {
                        return ['status' => 'complete-seller', 'user_id' => $linkedUser->id];
                    }
                }

                return ['status' => 'authenticated', 'user' => $linkedUser];
            }

            if ($emailUser) {
                return ['status' => 'conflict'];
            }

            if ($requestedRole === Role::SELLER->value) {
                return ['status' => 'complete-seller', 'user_id' => null];
            }

            $baseUsername = Str::of(Str::before($email, '@'))
                ->lower()
                ->replaceMatches('/[^a-z0-9_-]+/', '')
                ->substr(0, 24)
                ->value() ?: 'buyer';
            $username = $baseUsername;
            $suffix = 1;
            while (User::query()->where('username', $username)->exists()) {
                $username = substr($baseUsername, 0, 27).'-'.$suffix++;
            }

            $user = User::create([
                'name' => $googleUser->getName() ?: $baseUsername,
                'username' => $username,
                'email' => $email,
                'password' => Str::random(64),
                'role' => Role::BUYER,
                'google_id' => $googleId,
            ]);
            $user->forceFill(['email_verified_at' => now(), 'password_set_at' => null])->save();

            return ['status' => 'authenticated', 'user' => $user];
        });

        if ($result['status'] === 'complete-seller') {
            $request->session()->put('google_seller_registration', [
                'google_id' => $googleId,
                'email' => $email,
                'name' => $googleUser->getName() ?: '',
                'user_id' => $result['user_id'],
                'expires_at' => now()->addMinutes(30)->timestamp,
            ]);
            $request->session()->regenerate();

            return $this->frontendOAuthRedirect($request, 'seller-completion', $requestedRole);
        }

        if ($result['status'] === 'role-mismatch') {
            return $this->frontendOAuthRedirect($request, 'role-mismatch', $requestedRole);
        }

        if ($result['status'] !== 'authenticated' || ! $result['user'] instanceof User) {
            return $this->frontendOAuthRedirect($request, 'account-conflict', $requestedRole);
        }

        $user = $result['user'];
        Auth::guard('web')->login($user);
        $request->session()->regenerate();

        return $this->frontendOAuthRedirect($request, 'success', $requestedRole);
    }

    public function sellerRegistrationLocations(OrientalMindoroAddressService $addresses): JsonResponse
    {
        return response()->json([
            'province' => 'Oriental Mindoro',
            'region' => 'MIMAROPA',
            'municipalities' => $addresses->municipalities(),
        ]);
    }

    public function sellerRegistrationBarangays(string $municipalityCode, OrientalMindoroAddressService $addresses): JsonResponse
    {
        return response()->json(['barangays' => $addresses->barangays($municipalityCode)]);
    }

    public function googleSellerCompletion(Request $request): JsonResponse
    {
        $pending = $request->session()->get('google_seller_registration');
        abort_unless(
            is_array($pending)
            && isset($pending['google_id'], $pending['email'], $pending['expires_at'])
            && $pending['expires_at'] > now()->timestamp,
            401,
            'Your Google registration session has expired. Please continue with Google again.',
        );

        return response()->json([
            'email' => $pending['email'],
            'name' => $pending['name'] ?? '',
            'password_required' => empty($pending['user_id']),
        ]);
    }

    public function completeGoogleSellerRegistration(
        Request $request,
        SystemSettingsService $settings,
        SellerRegistrationPhoneVerificationService $phoneVerification,
        OrientalMindoroAddressService $addresses,
    ): JsonResponse {
        abort_unless($settings->getBoolean('account_registration_enabled') && $settings->getBoolean('seller_registration_enabled'), 403, 'Seller registration is currently unavailable.');
        $pending = $request->session()->get('google_seller_registration');
        abort_unless(
            is_array($pending)
            && isset($pending['google_id'], $pending['email'], $pending['expires_at'])
            && $pending['expires_at'] > now()->timestamp,
            401,
            'Your Google registration session has expired. Please continue with Google again.',
        );

        $rules = [
            'name' => ['required', 'string', 'max:120'],
            'phone_number' => ['nullable', 'string', 'max:30'],
            'municipality_code' => ['required', 'string', 'max:20'],
            'barangay_code' => ['required', 'string', 'max:20'],
            'street_address' => ['nullable', 'string', 'max:255'],
            'phone_verification_token' => ['nullable', 'string', 'size:64'],
            'terms_accepted' => ['required', 'accepted'],
        ];
        if (empty($pending['user_id'])) {
            $rules['password'] = ['required', 'string', 'min:'.$settings->getInt('minimum_password_length'), 'confirmed'];
        } else {
            $rules['password'] = ['prohibited'];
            $rules['password_confirmation'] = ['prohibited'];
        }
        $validated = $request->validate($rules);
        $phoneNumber = filled($validated['phone_number'] ?? null)
            ? PhilippinePhoneNumber::normalize($validated['phone_number'])
            : null;
        if (filled($validated['phone_number'] ?? null) && ! $phoneNumber) {
            throw ValidationException::withMessages([
                'phone_number' => 'Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).',
            ]);
        }
        if ($phoneNumber && blank($validated['phone_verification_token'] ?? null)) {
            throw ValidationException::withMessages([
                'phone_verification_token' => 'Verify your phone number before creating a seller account.',
            ]);
        }

        $address = $addresses->validAddress($validated['municipality_code'], $validated['barangay_code']);
        if (! $address) {
            throw ValidationException::withMessages([
                'barangay_code' => 'Select a barangay belonging to the selected Oriental Mindoro municipality.',
            ]);
        }

        try {
            $user = DB::transaction(function () use ($pending, $validated, $phoneNumber, $phoneVerification, $address, $request): User {
                $emailUser = User::withTrashed()->where('email', $pending['email'])->lockForUpdate()->first();
                $googleUser = User::withTrashed()->where('google_id', $pending['google_id'])->lockForUpdate()->first();
                if ($emailUser?->trashed() || $googleUser?->trashed() || ($emailUser && $googleUser && $emailUser->id !== $googleUser->id)) {
                    throw ValidationException::withMessages([
                        'email' => 'This Google account cannot be used to create a seller account. Please contact Farmgate support.',
                    ]);
                }

                $user = $pending['user_id']
                    ? User::query()->lockForUpdate()->find($pending['user_id'])
                    : null;
                if ($pending['user_id'] && (
                    ! $user
                    || $user->role !== Role::SELLER
                    || $user->google_id !== $pending['google_id']
                    || strtolower($user->email) !== $pending['email']
                )) {
                    throw ValidationException::withMessages([
                        'email' => 'This seller account is no longer eligible for completion. Sign in again to continue.',
                    ]);
                }

                if (! $user && $emailUser) {
                    throw ValidationException::withMessages([
                        'email' => 'An account already uses this email. Sign in to that account or use its account-linking workflow.',
                    ]);
                }

                $phoneVerifiedAt = $phoneNumber
                    ? $phoneVerification->consumeVerifiedRegistration($phoneNumber, $validated['phone_verification_token'])
                    : null;
                if (! $user) {
                    $baseUsername = Str::of(Str::before($pending['email'], '@'))
                        ->lower()
                        ->replaceMatches('/[^a-z0-9_-]+/', '')
                        ->substr(0, 24)
                        ->value() ?: 'seller';
                    $username = $baseUsername;
                    $suffix = 1;
                    while (User::query()->where('username', $username)->exists()) {
                        $username = substr($baseUsername, 0, 27).'-'.$suffix++;
                    }

                    $user = User::create([
                        'name' => $validated['name'],
                        'username' => $username,
                        'email' => $pending['email'],
                        'password' => $validated['password'],
                        'password_set_at' => now(),
                        'phone_number' => $phoneNumber,
                        'role' => Role::SELLER,
                        'google_id' => $pending['google_id'],
                    ]);
                    $user->forceFill([
                        'email_verified_at' => now(),
                        'requires_verification_for_publication' => true,
                    ])->save();
                } else {
                    $updates = ['name' => $validated['name']];
                    if ($phoneNumber) {
                        $updates['phone_number'] = $phoneNumber;
                    }
                    $user->forceFill($updates)->save();
                }
                if ($phoneVerifiedAt) {
                    $user->forceFill(['phone_verified_at' => $phoneVerifiedAt])->save();
                }

                $user->sellerProfile()->updateOrCreate([], [
                    'phone' => $phoneNumber ?? $user->phone_number,
                    'address' => $this->sellerAddress($validated['street_address'] ?? null, $address),
                    'pickup_province' => 'Oriental Mindoro',
                    'pickup_city_municipality' => $address['municipality']['name'],
                    'pickup_barangay' => $address['barangay']['name'],
                ]);
                $this->recordSellerTermsAcceptance($user, $request, $pending['user_id'] ? 200 : 201);

                return $user;
            });
        } catch (PhoneVerificationException $exception) {
            return response()->json([
                'message' => $exception->getMessage(),
                'errors' => ['phone_verification_token' => [$exception->getMessage()]],
            ], $exception->httpStatus);
        }

        Auth::guard('web')->login($user);
        $request->session()->forget('google_seller_registration');
        $request->session()->regenerate();

        return response()->json(['user' => $this->userPayload($user)], $pending['user_id'] ? 200 : 201);
    }

    public function logout(Request $request): JsonResponse
    {
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->json(['message' => 'Logged out successfully.']);
    }

    public function user(Request $request): JsonResponse
    {
        return response()->json(['user' => $this->userPayload($request->user())]);
    }

    private function sellerAddress(?string $streetAddress, array $address): string
    {
        return collect([
            filled($streetAddress) ? trim($streetAddress) : null,
            $address['barangay']['name'],
            $address['municipality']['name'],
            'Oriental Mindoro',
        ])->filter()->implode(', ');
    }

    private function recordSellerTermsAcceptance(User $user, Request $request, int $statusCode = 201): void
    {
        AuditLog::create([
            'user_id' => $user->id,
            'action' => 'seller.terms.accepted',
            'method' => 'POST',
            'route' => (string) $request->route()?->uri(),
            'status_code' => $statusCode,
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent(),
            'metadata' => [
                'documents' => [
                    ['name' => 'Farmgate Terms of Use', 'url' => '/#terms-of-use'],
                    ['name' => 'Farmgate Privacy Policy', 'url' => '/#privacy-policy'],
                ],
                'accepted_at' => now()->toIso8601String(),
            ],
        ]);
    }

    public function updateProfile(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user?->role, [Role::BUYER, Role::SELLER, Role::RIDER], true), 403);

        $rules = [
            'name' => ['required', 'string', 'max:120'],
            'username' => ['required', 'string', 'alpha_dash', 'min:3', 'max:32', Rule::unique('users', 'username')->ignore($user->id)],
        ];
        if (in_array($user->role, [Role::SELLER, Role::RIDER], true)) {
            $rules += [
                'email' => ['sometimes', 'required', 'string', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
                'business_name' => ['sometimes', 'nullable', 'string', 'max:255'],
                'business_phone' => ['sometimes', 'nullable', 'string', 'max:30'],
                'business_address' => ['sometimes', 'nullable', 'string', 'max:2000'],
            ];
        }
        $data = $request->validate($rules);
        if (array_key_exists('email', $data)) {
            $data['email'] = strtolower(trim($data['email']));
        }

        $emailChanged = isset($data['email']) && $data['email'] !== $user->email;
        DB::transaction(function () use ($user, $data, $emailChanged): void {
            $userData = array_intersect_key($data, array_flip(['name', 'username', 'email']));
            if ($emailChanged) {
                $user->forceFill(['email_verified_at' => null]);
            }
            $user->fill($userData)->save();

            if ($user->role === Role::SELLER) {
                $sellerProfileData = [];
                foreach ([
                    'business_name' => 'business_name',
                    'business_phone' => 'phone',
                    'business_address' => 'address',
                ] as $input => $column) {
                    if (array_key_exists($input, $data)) {
                        $sellerProfileData[$column] = $data[$input];
                    }
                }
                if ($sellerProfileData !== []) {
                    $user->sellerProfile()->firstOrCreate([])->fill($sellerProfileData)->save();
                }
            }
        });

        if ($emailChanged) {
            $user->sendEmailVerificationNotification();
        }

        return response()->json([
            'user' => $this->userPayload($user->refresh()),
            'email_verification_required' => $emailChanged,
        ]);
    }

    public function updatePassword(Request $request, SystemSettingsService $settings): JsonResponse
    {
        $user = $request->user();
        abort_unless($user instanceof User && in_array($user->role, [Role::BUYER, Role::SELLER, Role::RIDER], true), 403);

        $rules = [
            'password' => ['required', 'string', 'min:'.$settings->getInt('minimum_password_length'), 'confirmed'],
        ];
        if ($user->password_set_at !== null) {
            $rules['current_password'] = ['required', 'current_password:web'];
        }
        $data = $request->validate($rules);

        $user->forceFill([
            'password' => $data['password'],
            'password_set_at' => now(),
        ])->save();

        return response()->json([
            'message' => 'Password updated.',
            'user' => $this->userPayload($user->refresh()),
        ]);
    }

    public function updatePhoto(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()?->role, [Role::BUYER, Role::SELLER, Role::RIDER], true), 403);
        $data = $request->validate(['photo' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:10240', new ValidFarmgateImage]]);
        $user = $request->user();

        $previousPhoto = $user->profile_photo_path;
        $newPhoto = app(ImageUploadService::class)->storeOptimized($data['photo'], 'profile-photos', 'public', 2048);
        try {
            $user->forceFill(['profile_photo_path' => $newPhoto])->save();
        } catch (\Throwable $exception) {
            try {
                Storage::disk('public')->delete($newPhoto);
            } catch (\Throwable $cleanupException) {
                report($cleanupException);
            }

            throw $exception;
        }
        if ($previousPhoto) {
            try {
                if (! Storage::disk('public')->delete($previousPhoto)
                    && Storage::disk('public')->exists($previousPhoto)) {
                    report(new \RuntimeException('A replaced public profile image could not be removed.'));
                }
            } catch (\Throwable $cleanupException) {
                report($cleanupException);
            }
        }

        return response()->json(['user' => $this->userPayload($user->refresh())]);
    }

    public function deletePhoto(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()?->role, [Role::BUYER, Role::SELLER, Role::RIDER], true), 403);
        $user = $request->user();
        if ($user->profile_photo_path) {
            Storage::disk('public')->delete($user->profile_photo_path);
            $user->forceFill(['profile_photo_path' => null])->save();
        }

        return response()->json(['user' => $this->userPayload($user->refresh())]);
    }

    public function sendResetLink(Request $request): JsonResponse
    {
        $validated = $request->validate(['email' => ['required', 'email']]);
        Password::sendResetLink(['email' => $validated['email']]);

        return response()->json(['message' => 'If the account exists, reset instructions have been sent.']);
    }

    public function resetPassword(Request $request, SystemSettingsService $settings): JsonResponse
    {
        $validated = $request->validate([
            'token' => ['required', 'string'],
            'email' => ['required', 'email'],
            'password' => ['required', 'string', PasswordRule::min($settings->getInt('minimum_password_length')), 'confirmed'],
        ]);

        $status = Password::reset($validated, function (User $user, string $password): void {
            $user->forceFill([
                'password' => $password,
                'password_set_at' => now(),
                'remember_token' => Str::random(60),
            ])->save();
            $user->tokens()->delete();

            if (config('session.driver') === 'database') {
                $sessionTable = (string) config('session.table', 'sessions');
                if (Schema::hasTable($sessionTable)) {
                    DB::table($sessionTable)->where('user_id', $user->getAuthIdentifier())->delete();
                }
            }
        });

        if ($status !== Password::PASSWORD_RESET) {
            return response()->json(['message' => __($status)], 422);
        }

        return response()->json(['message' => 'Password reset successfully.']);
    }

    public function userPayload(User $user): array
    {
        $user->loadMissing(['sellerProfile', 'riderProfile']);
        $profilePhotoUrl = null;
        if ($user->profile_photo_path) {
            /** @var FilesystemAdapter $publicDisk */
            $publicDisk = Storage::disk('public');
            $profilePhotoUrl = $publicDisk->url($user->profile_photo_path);
        }

        return [
            'id' => $user->id,
            'name' => $user->name,
            'username' => $user->username ?: explode('@', $user->email)[0],
            'email' => $user->email,
            'phone_number' => $user->phone_number,
            'phone_verified_at' => $user->phone_verified_at,
            'email_verified_at' => $user->email_verified_at,
            'password_setup_complete' => $user->password_set_at !== null,
            'created_at' => $user->created_at,
            'profile_photo_url' => $profilePhotoUrl,
            'role' => $user->role->value,
            'requires_verification_for_publication' => (bool) $user->requires_verification_for_publication,
            'seller_profile' => $user->sellerProfile,
            'rider_profile' => $user->riderProfile,
        ];
    }

    private function googleIsConfigured(): bool
    {
        return filled(config('services.google.client_id'))
            && filled(config('services.google.client_secret'))
            && filled(config('services.google.redirect'));
    }

    private function frontendOAuthRedirect(Request $request, string $result, ?string $loginRole = null): RedirectResponse
    {
        $frontendUrl = self::PRODUCTION_FRONTEND_URLS[$request->getHost()]
            ?? rtrim((string) config('services.frontend_url'), '/');
        $completion = $result === 'seller-completion' ? '&complete_seller_account=1' : '';
        $role = strtolower((string) ($loginRole ?? $request->session()->get('google_auth_requested_role', $request->query('role', ''))));
        $roleQuery = $role === 'seller' ? '&login_role=seller' : '';

        return redirect()->away($frontendUrl.'/?oauth='.rawurlencode($result).$completion.$roleQuery.'#marketplace');
    }

    private function googleCallbackUrl(Request $request): string
    {
        return isset(self::PRODUCTION_FRONTEND_URLS[$request->getHost()])
            ? self::PRODUCTION_FRONTEND_URLS[$request->getHost()].'/api/auth/google/callback'
            : (string) config('services.google.redirect');
    }

    private function recordLogin(?User $user, string $identifier, Request $request, bool $successful): void
    {
        $data = [
            'attempted_identifier' => $identifier,
            'was_successful' => $successful,
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent(),
        ];

        if ($user) {
            $user->loginHistory()->create($data);

            return;
        }

        LoginHistory::create($data);
    }
}
