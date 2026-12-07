<?php

namespace App\Http\Controllers\Api\Seller;

use App\Enums\ListingStatus;
use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\LivestockListing;
use App\Models\SellerBusinessDocument;
use App\Models\SellerIdentityDocument;
use App\Models\SellerProfile;
use App\Models\User;
use App\Notifications\SellerVerificationStatusNotification;
use App\Rules\ValidFarmgateImage;
use App\Services\ImageUploadService;
use App\Services\PromotionPricingService;
use App\Support\FarmgateImage;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ShopProfileController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $profile = $seller->sellerProfile()->firstOrCreate([]);

        return response()->json(['profile' => $this->sellerPayload($profile, $seller)]);
    }

    public function settings(Request $request): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $profile = $seller->sellerProfile()->firstOrCreate([]);

        return response()->json(['settings' => $this->availabilityPayload($profile)]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $data = $request->validate([
            'shop_description' => ['nullable', 'string', 'max:2000'],
            'away_return_date' => ['nullable', 'date_format:Y-m-d'],
            'selling_paused' => ['required', 'boolean'],
            'opening_hours' => ['required', 'array', 'size:7'],
            'opening_hours.*.day_of_week' => ['required', 'integer', 'distinct', 'between:0,6'],
            'opening_hours.*.opening_time' => ['nullable', 'date_format:H:i'],
            'opening_hours.*.closing_time' => ['nullable', 'date_format:H:i'],
            'opening_hours.*.is_closed' => ['required', 'boolean'],
            'opening_hours.*.is_open_24_hours' => ['required', 'boolean'],
        ]);

        foreach ($data['opening_hours'] as $index => $hours) {
            if ($hours['is_closed'] && $hours['is_open_24_hours']) {
                throw ValidationException::withMessages([
                    "opening_hours.$index.is_open_24_hours" => 'A day cannot be marked closed and open all day.',
                ]);
            }

            if ($hours['is_closed'] || $hours['is_open_24_hours']) {
                continue;
            }

            if (! filled($hours['opening_time']) || ! filled($hours['closing_time']) || $hours['opening_time'] === $hours['closing_time']) {
                throw ValidationException::withMessages([
                    "opening_hours.$index.closing_time" => 'Choose different opening and closing times, or mark the day closed or open all day.',
                ]);
            }
        }

        $awayUntil = null;
        if (filled($data['away_return_date'] ?? null)) {
            $returnDate = Carbon::createFromFormat('Y-m-d', $data['away_return_date'], 'Asia/Manila')->startOfDay();
            if ($returnDate->lessThanOrEqualTo(Carbon::now('Asia/Manila')->startOfDay())) {
                throw ValidationException::withMessages([
                    'away_return_date' => 'Choose a future return date.',
                ]);
            }
            $awayUntil = $returnDate->utc();
        }

        $profile = DB::transaction(function () use ($seller, $data, $awayUntil): SellerProfile {
            $profile = $seller->sellerProfile()->lockForUpdate()->firstOrCreate([]);
            $profile->forceFill([
                'shop_description' => trim((string) ($data['shop_description'] ?? '')),
                'away_until' => $awayUntil,
                'selling_paused_at' => $data['selling_paused']
                    ? ($profile->selling_paused_at ?? now())
                    : null,
                'opening_hours' => collect($data['opening_hours'])
                    ->sortBy('day_of_week')
                    ->values()
                    ->all(),
            ])->save();

            return $profile;
        });

        return response()->json(['settings' => $this->availabilityPayload($profile)]);
    }

    public function preview(Request $request, PromotionPricingService $pricing): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $profile = $seller->sellerProfile()->firstOrCreate([]);
        $listings = $seller->livestockListings()
            ->withMarketplaceMetrics()
            ->with(['category:id,name,slug', 'images:id,listing_id,url,alt_text'])
            ->whereIn('status', [
                ListingStatus::ACTIVE->value,
                ListingStatus::DRAFT->value,
                ListingStatus::PENDING_REVIEW->value,
            ])
            ->where('quantity', '>', 0)
            ->latest()
            ->paginate(12);
        $pricing->attach($listings->getCollection());
        $listings->getCollection()->each(function (LivestockListing $listing): void {
            $listing->normalizeMarketplaceMetrics();
            $listing->setAttribute('preview_status', $listing->status->value);
        });

        return response()->json([
            'seller' => [
                'id' => $seller->id,
                'name' => $seller->name,
                'shop_name' => $profile->shop_name,
                'business_name' => $profile->business_name,
                'shop_image_url' => $profile->shopImageUrl($seller, true),
                'shop_banner_url' => $profile->shopBannerUrl($seller, true),
                'shop_primary_color' => $profile->shop_primary_color,
                'shop_accent_color' => $profile->shop_accent_color,
                'is_verified' => $profile->verification_status === 'VERIFIED' && (bool) $profile->is_verified,
                'shop_is_public' => $seller->isPubliclyVisibleSeller(),
                'verification_status' => $profile->verification_status,
            ],
            'listings' => $listings,
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $data = $request->validate([
            'shop_name' => ['required', 'string', 'min:2', 'max:120'],
            'shop_image' => [
                'nullable',
                'image',
                'mimes:jpeg,jpg,png,webp',
                'max:10240',
                'dimensions:min_width=256,min_height=256',
                new ValidFarmgateImage,
            ],
            'shop_banner' => [
                'nullable',
                'image',
                'mimes:jpeg,jpg,png,webp',
                'max:10240',
                'dimensions:min_width=960,min_height=240,max_width=16384,max_height=16384',
                new ValidFarmgateImage,
            ],
            'remove_shop_image' => ['sometimes', 'boolean'],
            'remove_shop_banner' => ['sometimes', 'boolean'],
        ]);
        if (($request->hasFile('shop_image') && $request->boolean('remove_shop_image'))
            || ($request->hasFile('shop_banner') && $request->boolean('remove_shop_banner'))) {
            throw ValidationException::withMessages([
                'shop_image' => 'Choose either a replacement image or removal, not both.',
            ]);
        }
        $profile = $seller->sellerProfile()->firstOrCreate([]);
        $previousMedia = [
            'shop_image_path' => $profile->shop_image_path,
            'shop_banner_path' => $profile->shop_banner_path,
        ];
        $newMedia = [];
        $diskName = $seller->requires_verification_for_publication ? 'seller_private' : 'public';

        foreach ([
            'shop_image' => 'shop_image_path',
            'shop_banner' => 'shop_banner_path',
        ] as $fileField => $pathField) {
            if ($request->hasFile($fileField)) {
                $newPath = app(ImageUploadService::class)->storeOptimized($request->file($fileField), 'seller-shops', $diskName);
                if (! is_string($newPath) || $newPath === '') {
                    $this->deleteStoredMedia($newMedia, $diskName);
                    throw new \RuntimeException('The shop image could not be stored.');
                }
                $newMedia[$pathField] = $newPath;
            }
        }

        try {
            $profile->forceFill([
                'shop_name' => trim($data['shop_name']),
                ...$newMedia,
                ...($request->boolean('remove_shop_image') ? ['shop_image_path' => null] : []),
                ...($request->boolean('remove_shop_banner') ? ['shop_banner_path' => null] : []),
            ])->save();
        } catch (\Throwable $exception) {
            $this->deleteStoredMedia($newMedia, $diskName);
            throw $exception;
        }

        foreach ($previousMedia as $field => $previousPath) {
            $currentPath = $profile->getAttribute($field);
            if ($previousPath && $previousPath !== $currentPath
                && Storage::disk($diskName)->exists($previousPath)
                && ! Storage::disk($diskName)->delete($previousPath)) {
                report(new \RuntimeException('A replaced seller shop image could not be removed.'));
            }
        }

        return response()->json(['profile' => $this->sellerPayload($profile->fresh(), $seller)]);
    }

    public function updateDetails(Request $request): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $data = $request->validate([
            'shop_name' => ['required', 'string', 'min:2', 'max:120'],
            'shop_description' => ['sometimes', 'nullable', 'string', 'max:500'],
            'phone' => ['nullable', 'string', 'max:30', 'regex:/^(?:\\+?63|0)9\\d{9}$/'],
        ]);
        $profile = $seller->sellerProfile()->firstOrCreate([]);
        $profile->forceFill([
            'shop_name' => trim($data['shop_name']),
            'phone' => trim((string) ($data['phone'] ?? '')) ?: null,
            ...array_key_exists('shop_description', $data)
                ? ['shop_description' => trim((string) ($data['shop_description'] ?? ''))]
                : [],
        ])->save();

        return response()->json(['profile' => $this->sellerPayload($profile->fresh(), $seller)]);
    }

    public function updateDesign(Request $request): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $data = $request->validate([
            'shop_primary_color' => ['required', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'shop_accent_color' => ['required', 'regex:/^#[0-9A-Fa-f]{6}$/'],
        ]);
        if ($this->contrastRatio($data['shop_primary_color'], '#FFFFFF') < 4.5) {
            throw ValidationException::withMessages([
                'shop_primary_color' => 'Choose a primary color with at least 4.5:1 contrast against white text.',
            ]);
        }
        if ($this->contrastRatio($data['shop_accent_color'], '#233A2C') < 4.5) {
            throw ValidationException::withMessages([
                'shop_accent_color' => 'Choose an accent color with at least 4.5:1 contrast against the storefront text.',
            ]);
        }
        $profile = $seller->sellerProfile()->firstOrCreate([]);
        $profile->forceFill([
            'shop_primary_color' => strtoupper($data['shop_primary_color']),
            'shop_accent_color' => strtoupper($data['shop_accent_color']),
        ])->save();

        return response()->json(['profile' => $this->sellerPayload($profile->fresh(), $seller)]);
    }

    private function contrastRatio(string $first, string $second): float
    {
        $luminance = static function (string $color): float {
            $channels = array_map(
                static fn (string $channel): float => hexdec($channel) / 255,
                str_split(ltrim($color, '#'), 2),
            );
            $linear = array_map(
                static fn (float $channel): float => $channel <= 0.04045 ? $channel / 12.92 : (($channel + 0.055) / 1.055) ** 2.4,
                $channels,
            );

            return 0.2126 * $linear[0] + 0.7152 * $linear[1] + 0.0722 * $linear[2];
        };
        $firstLuminance = $luminance($first);
        $secondLuminance = $luminance($second);

        return (max($firstLuminance, $secondLuminance) + 0.05) / (min($firstLuminance, $secondLuminance) + 0.05);
    }

    private function deleteStoredMedia(array $media, string $diskName): void
    {
        $disk = Storage::disk($diskName);
        foreach ($media as $path) {
            if ($disk->exists($path) && ! $disk->delete($path)) {
                report(new \RuntimeException('An unsaved seller shop image could not be removed.'));
            }
        }
    }

    public function submitVerification(Request $request): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $data = $request->validate([
            'identity_document' => ['required', 'file', 'mimes:jpeg,jpg,png,webp,pdf', 'max:10240', new ValidFarmgateImage(['application/pdf'], 8 * 1024 * 1024)],
            'business_document' => ['required', 'file', 'mimes:jpeg,jpg,png,webp,pdf', 'max:10240', new ValidFarmgateImage(['application/pdf'], 8 * 1024 * 1024)],
            'business_document_type' => ['required', Rule::in(['DTI', 'BIR'])],
        ]);
        $identity = $this->prepareVerificationFile($data['identity_document'], 'identity_document');
        $business = $this->prepareVerificationFile($data['business_document'], 'business_document');
        $identityPath = 'seller/'.$seller->id.'/identity/'.Str::uuid().'.enc';
        $businessPath = 'seller/'.$seller->id.'/business/'.Str::uuid().'.enc';
        $disk = Storage::disk('rider_private');
        $previousPaths = [];

        try {
            $this->storeEncryptedVerificationFile($identityPath, $identity['contents'], 'identity document');
            $this->storeEncryptedVerificationFile($businessPath, $business['contents'], 'business document');

            [$profile, $previousPaths] = DB::transaction(function () use ($request, $seller, $data, $identityPath, $identity, $businessPath, $business): array {
                $profile = $seller->sellerProfile()->firstOrCreate([]);
                $profile = SellerProfile::query()
                    ->whereKey($profile->getKey())
                    ->lockForUpdate()
                    ->firstOrFail();
                $now = now();

                $document = $profile->identityDocument()->lockForUpdate()->first();
                $previousPaths = array_filter([$document?->encrypted_path]);
                if ($document) {
                    $document->forceFill([
                        'encrypted_path' => $identityPath,
                        'mime_type' => $identity['mime_type'],
                        'size' => strlen($identity['contents']),
                        'uploaded_at' => $now,
                    ])->save();
                } else {
                    $profile->identityDocument()->create([
                        'seller_profile_id' => $profile->id,
                        'encrypted_path' => $identityPath,
                        'mime_type' => $identity['mime_type'],
                        'size' => strlen($identity['contents']),
                        'uploaded_at' => $now,
                    ]);
                }

                $businessDocument = $profile->businessDocument()->lockForUpdate()->first();
                $fromBusinessType = $businessDocument?->document_type;
                if ($businessDocument) {
                    $previousPaths[] = $businessDocument->encrypted_path;
                    $businessDocument->forceFill([
                        'document_type' => $data['business_document_type'],
                        'encrypted_path' => $businessPath,
                        'mime_type' => $business['mime_type'],
                        'size' => strlen($business['contents']),
                        'uploaded_at' => $now,
                    ])->save();
                } else {
                    $profile->businessDocument()->create([
                        'seller_profile_id' => $profile->id,
                        'document_type' => $data['business_document_type'],
                        'encrypted_path' => $businessPath,
                        'mime_type' => $business['mime_type'],
                        'size' => strlen($business['contents']),
                        'uploaded_at' => $now,
                    ]);
                }

                $fromStatus = $profile->verification_status;
                $profile->forceFill([
                    'verification_status' => 'PENDING',
                    'verification_rejection_reason' => null,
                    'verification_submitted_at' => $now,
                    'verification_reviewed_at' => null,
                    'verification_reviewer_id' => null,
                    'is_verified' => false,
                ])->save();

                AuditLog::query()->create([
                    'user_id' => $seller->id,
                    'action' => 'seller.identity.submitted',
                    'method' => $request->method(),
                    'route' => $request->path(),
                    'status_code' => 201,
                    'entity_type' => 'SELLER_PROFILE',
                    'entity_id' => (string) $profile->id,
                    'description' => 'Seller identity and '.$data['business_document_type'].' business documents were submitted for review.',
                    'before_values' => ['verification_status' => $fromStatus],
                    'after_values' => ['verification_status' => 'PENDING', 'business_document_type' => $data['business_document_type']],
                    'changed_fields' => [
                        ['field' => 'verification_status', 'old' => $fromStatus, 'new' => 'PENDING'],
                        ['field' => 'business_document_type', 'old' => $fromBusinessType, 'new' => $data['business_document_type']],
                    ],
                ]);

                $seller->notify(new SellerVerificationStatusNotification('PENDING', $now->toISOString()));

                return [$profile->fresh(), $previousPaths];
            });
        } catch (\Throwable $exception) {
            try {
                foreach ([$identityPath, $businessPath] as $path) {
                    if ($disk->exists($path) && ! $disk->delete($path)) {
                        report(new \RuntimeException('A failed seller verification document upload remains in private storage.'));
                    }
                }
            } catch (\Throwable $cleanupException) {
                report($cleanupException);
            }

            throw $exception;
        }

        foreach (array_unique($previousPaths) as $previousPath) {
            if ($previousPath === $identityPath || $previousPath === $businessPath) {
                continue;
            }
            foreach ([$previousPath, $previousPath.'.preview'] as $oldPath) {
                if ($disk->exists($oldPath) && ! $disk->delete($oldPath)) {
                    report(new \RuntimeException('A replaced seller verification document could not be removed from private storage.'));
                }
            }
        }

        return response()->json(['profile' => $this->sellerPayload($profile, $seller)], 201);
    }

    /**
     * @return array{contents: string, mime_type: string}
     */
    private function prepareVerificationFile(UploadedFile $file, string $field): array
    {
        if (str_starts_with((string) $file->getMimeType(), 'image/')) {
            $dimensions = @getimagesize($file->getRealPath());
            if (! $dimensions || min($dimensions[0], $dimensions[1]) < 360) {
                throw ValidationException::withMessages([
                    $field => 'Use a clear document image with both dimensions at least 360 pixels.',
                ]);
            }
        }

        $isImage = FarmgateImage::isImage($file);
        $contents = $isImage
            ? app(ImageUploadService::class)->encode($file, 2560, 94)
            : file_get_contents($file->getRealPath());
        if (! is_string($contents)) {
            throw new \RuntimeException('The verification document could not be read.');
        }

        return [
            'contents' => $contents,
            'mime_type' => $isImage ? 'image/webp' : ($file->getMimeType() ?: 'application/octet-stream'),
        ];
    }

    private function storeEncryptedVerificationFile(string $path, string $contents, string $label): void
    {
        $disk = Storage::disk('rider_private');
        if ($disk->put($path, Crypt::encryptString($contents))) {
            return;
        }
        if ($disk->exists($path) && ! $disk->delete($path)) {
            report(new \RuntimeException("A partially written seller {$label} remains in private storage."));
        }

        abort(503, "The encrypted seller {$label} could not be stored. Please retry.");
    }

    public function adminIndex(Request $request): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        $filters = $request->validate([
            'status' => ['nullable', Rule::in(['ALL', 'NOT_SUBMITTED', 'PENDING', 'VERIFIED', 'REJECTED'])],
            'search' => ['nullable', 'string', 'max:120'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $query = SellerProfile::query()
            ->with('user:id,name')
            ->whereHas('user', fn (Builder $users) => $users->where('role', Role::SELLER));
        if (($filters['status'] ?? 'PENDING') !== 'ALL') {
            $query->where('verification_status', $filters['status'] ?? 'PENDING');
        }
        if (filled($filters['search'] ?? null)) {
            $term = '%'.trim($filters['search']).'%';
            $query->where(function (Builder $profiles) use ($term): void {
                $profiles->where('shop_name', 'like', $term)
                    ->orWhere('business_name', 'like', $term)
                    ->orWhereHas('user', fn (Builder $users) => $users->where('name', 'like', $term));
            });
        }

        $sellers = $query->orderByDesc('verification_submitted_at')->orderByDesc('id')
            ->paginate(15)
            ->withQueryString();
        $sellers->getCollection()->transform(fn (SellerProfile $profile): array => [
            'id' => $profile->user_id,
            'name' => $profile->user?->name ?? 'Seller',
            'shop_name' => $profile->shop_name,
            'verification_status' => $profile->verification_status,
            'submitted_at' => $profile->verification_submitted_at?->toIso8601String(),
            'reviewed_at' => $profile->verification_reviewed_at?->toIso8601String(),
        ]);

        return response()->json(['sellers' => $sellers]);
    }

    public function adminShow(Request $request, User $seller): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        abort_unless($seller->role === Role::SELLER, 404);
        $profile = $seller->sellerProfile()->with(['identityDocument', 'businessDocument'])->firstOrFail();

        return response()->json(['seller' => $this->adminPayload($seller, $profile, $request->user())]);
    }

    public function adminMarkBusinessDocumentReviewed(Request $request, User $seller): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        abort_unless($seller->role === Role::SELLER, 404);
        $profile = DB::transaction(function () use ($request, $seller): SellerProfile {
            $profile = SellerProfile::query()->where('user_id', $seller->id)->lockForUpdate()->firstOrFail();
            $document = $profile->businessDocument()->firstOrFail();
            $viewed = AuditLog::query()
                ->where('user_id', $request->user()->id)
                ->where('entity_type', 'SELLER_PROFILE')
                ->where('entity_id', (string) $profile->id)
                ->where('action', 'seller.business_document.document_viewed')
                ->where('metadata->document_id', $document->id)
                ->where('created_at', '>=', $document->uploaded_at)
                ->exists();
            abort_unless($viewed, 409, 'Open the DTI/BIR document before confirming that you reviewed it.');

            AuditLog::query()->create([
                'user_id' => $request->user()->id,
                'action' => 'seller.business_document.document_reviewed',
                'method' => $request->method(),
                'route' => $request->path(),
                'status_code' => 200,
                'entity_type' => 'SELLER_PROFILE',
                'entity_id' => (string) $profile->id,
                'description' => 'Admin confirmed review of the protected seller '.$document->document_type.' business document.',
                'metadata' => ['document_id' => $document->id, 'document_type' => $document->document_type],
            ]);

            return $profile->load(['identityDocument', 'businessDocument']);
        });

        return response()->json(['seller' => $this->adminPayload($seller, $profile, $request->user())]);
    }

    public function adminMarkDocumentReviewed(Request $request, User $seller): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        abort_unless($seller->role === Role::SELLER, 404);
        $profile = DB::transaction(function () use ($request, $seller): SellerProfile {
            $profile = SellerProfile::query()->where('user_id', $seller->id)->lockForUpdate()->firstOrFail();
            $document = $profile->identityDocument()->firstOrFail();
            $viewed = AuditLog::query()
                ->where('user_id', $request->user()->id)
                ->where('entity_type', 'SELLER_PROFILE')
                ->where('entity_id', (string) $profile->id)
                ->where('action', 'seller.identity.document_viewed')
                ->where('metadata->document_id', $document->id)
                ->where('created_at', '>=', $document->uploaded_at)
                ->exists();
            abort_unless($viewed, 409, 'Open the private document before confirming that you reviewed it.');

            AuditLog::query()->create([
                'user_id' => $request->user()->id,
                'action' => 'seller.identity.document_reviewed',
                'method' => $request->method(),
                'route' => $request->path(),
                'status_code' => 200,
                'entity_type' => 'SELLER_PROFILE',
                'entity_id' => (string) $profile->id,
                'description' => 'Admin confirmed review of the protected seller identity document.',
                'metadata' => ['document_id' => $document->id],
            ]);

            return $profile->load('identityDocument');
        });

        return response()->json(['seller' => $this->adminPayload($seller, $profile, $request->user())]);
    }

    public function adminDecision(Request $request, User $seller): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        abort_unless($seller->role === Role::SELLER, 404);
        $data = $request->validate([
            'status' => ['required', Rule::in(['VERIFIED', 'REJECTED'])],
            'rejection_reason' => ['nullable', 'string', 'min:8', 'max:255', 'required_if:status,REJECTED'],
        ]);
        if ($data['status'] === 'REJECTED') {
            $data['rejection_reason'] = $this->safeRejectionReason($data['rejection_reason']);
            if (mb_strlen($data['rejection_reason']) < 8) {
                throw ValidationException::withMessages([
                    'rejection_reason' => 'Provide a clear reason of at least 8 characters without sensitive identity numbers.',
                ]);
            }
        }

        $updated = DB::transaction(function () use ($request, $seller, $data): SellerProfile {
            $profile = SellerProfile::query()->where('user_id', $seller->id)->lockForUpdate()->firstOrFail();
            abort_unless($profile->verification_status === 'PENDING', 409, 'Only a pending seller verification can be reviewed.');
            $document = $profile->identityDocument()->first();
            abort_unless($document, 409, 'A submitted identity document is required before review.');
            $documentReviewed = AuditLog::query()
                ->where('user_id', $request->user()->id)
                ->where('entity_type', 'SELLER_PROFILE')
                ->where('entity_id', (string) $profile->id)
                ->where('action', 'seller.identity.document_reviewed')
                ->where('metadata->document_id', $document->id)
                ->where('created_at', '>=', $document->uploaded_at)
                ->exists();
            abort_unless($documentReviewed, 409, 'Open and confirm review of the identity document before recording a decision.');
            if ($data['status'] === 'VERIFIED') {
                $businessDocument = $profile->businessDocument()->first();
                abort_unless($businessDocument, 409, 'A DTI or BIR business document is required before seller verification can be approved.');
                $businessDocumentReviewed = AuditLog::query()
                    ->where('user_id', $request->user()->id)
                    ->where('entity_type', 'SELLER_PROFILE')
                    ->where('entity_id', (string) $profile->id)
                    ->where('action', 'seller.business_document.document_reviewed')
                    ->where('metadata->document_id', $businessDocument->id)
                    ->where('created_at', '>=', $businessDocument->uploaded_at)
                    ->exists();
                abort_unless($businessDocumentReviewed, 409, 'Open and confirm review of the DTI/BIR business document before approving verification.');
            }

            $fromStatus = $profile->verification_status;
            $now = now();
            $profile->forceFill([
                'verification_status' => $data['status'],
                'verification_rejection_reason' => $data['status'] === 'REJECTED' ? trim($data['rejection_reason']) : null,
                'verification_reviewed_at' => $now,
                'verification_reviewer_id' => $request->user()->id,
                'is_verified' => $data['status'] === 'VERIFIED',
            ])->save();

            AuditLog::query()->create([
                'user_id' => $request->user()->id,
                'action' => $data['status'] === 'VERIFIED' ? 'seller.identity.approved' : 'seller.identity.rejected',
                'method' => $request->method(),
                'route' => $request->path(),
                'status_code' => 200,
                'entity_type' => 'SELLER_PROFILE',
                'entity_id' => (string) $profile->id,
                'description' => $data['status'] === 'VERIFIED'
                    ? 'Admin approved seller identity verification.'
                    : 'Admin rejected seller identity verification.',
                'before_values' => ['verification_status' => $fromStatus],
                'after_values' => ['verification_status' => $data['status']],
                'changed_fields' => [['field' => 'verification_status', 'old' => $fromStatus, 'new' => $data['status']]],
            ]);

            $seller->notify(new SellerVerificationStatusNotification($data['status'], $now->toISOString()));

            return $profile->fresh();
        });

        return response()->json(['seller' => $this->adminPayload($seller, $updated, $request->user())]);
    }

    public function adminDocument(Request $request, User $seller): Response
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        abort_unless($seller->role === Role::SELLER, 404);
        $profile = $seller->sellerProfile()->with('identityDocument')->firstOrFail();
        $document = $profile->identityDocument;
        abort_unless($document, 404);

        $disk = Storage::disk('rider_private');
        abort_unless($disk->exists($document->encrypted_path), 404, 'The requested identity document could not be found.');
        try {
            $contents = Crypt::decryptString($disk->get($document->encrypted_path));
        } catch (DecryptException $exception) {
            report($exception);
            abort(500, 'The requested identity document could not be decrypted.');
        }

        AuditLog::query()->create([
            'user_id' => $request->user()->id,
            'action' => 'seller.identity.document_viewed',
            'method' => $request->method(),
            'route' => $request->path(),
            'status_code' => 200,
            'entity_type' => 'SELLER_PROFILE',
            'entity_id' => (string) $profile->id,
            'description' => 'Admin accessed the protected seller identity document.',
            'metadata' => ['document_id' => $document->id],
        ]);

        return response($contents, 200, [
            'Content-Type' => $document->mime_type,
            'Content-Disposition' => 'inline; filename="seller-identity-document"',
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function adminBusinessDocument(Request $request, User $seller): Response
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        abort_unless($seller->role === Role::SELLER, 404);
        $profile = $seller->sellerProfile()->with('businessDocument')->firstOrFail();
        $document = $profile->businessDocument;
        abort_unless($document, 404);

        $disk = Storage::disk('rider_private');
        abort_unless($disk->exists($document->encrypted_path), 404, 'The requested DTI/BIR document could not be found.');
        try {
            $contents = Crypt::decryptString($disk->get($document->encrypted_path));
        } catch (DecryptException $exception) {
            report($exception);
            abort(500, 'The requested DTI/BIR document could not be decrypted.');
        }

        AuditLog::query()->create([
            'user_id' => $request->user()->id,
            'action' => 'seller.business_document.document_viewed',
            'method' => $request->method(),
            'route' => $request->path(),
            'status_code' => 200,
            'entity_type' => 'SELLER_PROFILE',
            'entity_id' => (string) $profile->id,
            'description' => 'Admin accessed the protected seller '.$document->document_type.' business document.',
            'metadata' => ['document_id' => $document->id, 'document_type' => $document->document_type],
        ]);

        return response($contents, 200, [
            'Content-Type' => $document->mime_type,
            'Content-Disposition' => 'inline; filename="seller-'.$document->document_type.'-business-document"',
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    private function sellerPayload(SellerProfile $profile, User $seller): array
    {
        return [
            'shop_name' => $profile->shop_name,
            'business_name' => $profile->business_name,
            'shop_description' => $profile->shop_description,
            'shop_image_url' => $profile->shopImageUrl($seller, true),
            'shop_banner_url' => $profile->shopBannerUrl($seller, true),
            'phone' => $profile->phone,
            'address' => $profile->address,
            'pickup_barangay' => $profile->pickup_barangay,
            'pickup_city_municipality' => $profile->pickup_city_municipality,
            'pickup_province' => $profile->pickup_province,
            'latitude' => $profile->latitude,
            'longitude' => $profile->longitude,
            'pickup_location_confirmed' => (bool) $profile->pickup_location_confirmed,
            'shop_primary_color' => $profile->shop_primary_color,
            'shop_accent_color' => $profile->shop_accent_color,
            'shop_status' => $profile->shop_status,
            'requires_verification_for_publication' => (bool) $seller->requires_verification_for_publication,
            'shop_publicly_visible' => $seller->isPubliclyVisibleSeller(),
            'verification_status' => $profile->verification_status,
            'verification_rejection_reason' => $profile->verification_rejection_reason,
            'verification_submitted_at' => $profile->verification_submitted_at?->toIso8601String(),
            'verification_reviewed_at' => $profile->verification_reviewed_at?->toIso8601String(),
        ];
    }

    private function availabilityPayload(SellerProfile $profile): array
    {
        $isAway = $profile->away_until?->isFuture() ?? false;

        return [
            'shop_description' => $profile->shop_description,
            'away_return_date' => $isAway ? $profile->away_until->setTimezone('Asia/Manila')->format('Y-m-d') : null,
            'is_away' => $isAway,
            'selling_paused' => $profile->selling_paused_at !== null,
            'opening_hours' => $profile->opening_hours ?? [],
            'timezone' => 'Asia/Manila',
        ];
    }

    private function adminPayload(User $seller, SellerProfile $profile, User $reviewer): array
    {
        $document = $profile->identityDocument;
        $businessDocument = $profile->businessDocument;

        return [
            'id' => $seller->id,
            'name' => $seller->name,
            'shop_name' => $profile->shop_name,
            'business_name' => $profile->business_name,
            'shop_image_url' => $profile->shop_image_path
                ? ($seller->requires_verification_for_publication
                    ? route('admin.seller-shop-image.show', ['seller' => $seller->id])
                    : Storage::disk('public')->url($profile->shop_image_path))
                : null,
            'verification_status' => $profile->verification_status,
            'verification_rejection_reason' => $profile->verification_rejection_reason,
            'submitted_at' => $profile->verification_submitted_at?->toIso8601String(),
            'reviewed_at' => $profile->verification_reviewed_at?->toIso8601String(),
            'document' => $document ? [
                'mime_type' => $document->mime_type,
                'size' => $document->size,
                'uploaded_at' => $document->uploaded_at?->toIso8601String(),
                'viewed_by_current_admin' => AuditLog::query()
                    ->where('user_id', $reviewer->id)
                    ->where('entity_type', 'SELLER_PROFILE')
                    ->where('entity_id', (string) $profile->id)
                    ->where('action', 'seller.identity.document_viewed')
                    ->where('metadata->document_id', $document->id)
                    ->where('created_at', '>=', $document->uploaded_at)
                    ->exists(),
                'reviewed_by_current_admin' => AuditLog::query()
                    ->where('user_id', $reviewer->id)
                    ->where('entity_type', 'SELLER_PROFILE')
                    ->where('entity_id', (string) $profile->id)
                    ->where('action', 'seller.identity.document_reviewed')
                    ->where('metadata->document_id', $document->id)
                    ->where('created_at', '>=', $document->uploaded_at)
                    ->exists(),
                'view_url' => URL::temporarySignedRoute(
                    'admin.seller-verification-document',
                    now()->addMinutes(5),
                    ['seller' => $seller->id],
                ),
                'download_url' => URL::temporarySignedRoute(
                    'admin.seller-verification-document',
                    now()->addMinutes(5),
                    ['seller' => $seller->id, 'original' => 1],
                ),
            ] : null,
            'business_document' => $businessDocument ? [
                'document_type' => $businessDocument->document_type,
                'mime_type' => $businessDocument->mime_type,
                'size' => $businessDocument->size,
                'uploaded_at' => $businessDocument->uploaded_at?->toIso8601String(),
                'viewed_by_current_admin' => AuditLog::query()
                    ->where('user_id', $reviewer->id)
                    ->where('entity_type', 'SELLER_PROFILE')
                    ->where('entity_id', (string) $profile->id)
                    ->where('action', 'seller.business_document.document_viewed')
                    ->where('metadata->document_id', $businessDocument->id)
                    ->where('created_at', '>=', $businessDocument->uploaded_at)
                    ->exists(),
                'reviewed_by_current_admin' => AuditLog::query()
                    ->where('user_id', $reviewer->id)
                    ->where('entity_type', 'SELLER_PROFILE')
                    ->where('entity_id', (string) $profile->id)
                    ->where('action', 'seller.business_document.document_reviewed')
                    ->where('metadata->document_id', $businessDocument->id)
                    ->where('created_at', '>=', $businessDocument->uploaded_at)
                    ->exists(),
                'view_url' => URL::temporarySignedRoute(
                    'admin.seller-business-verification-document',
                    now()->addMinutes(5),
                    ['seller' => $seller->id],
                ),
                'download_url' => URL::temporarySignedRoute(
                    'admin.seller-business-verification-document',
                    now()->addMinutes(5),
                    ['seller' => $seller->id, 'original' => 1],
                ),
            ] : null,
            'audit_history' => AuditLog::query()
                ->with('actor:id,name')
                ->where('entity_type', 'SELLER_PROFILE')
                ->where('entity_id', (string) $profile->id)
                ->where(function ($query): void {
                    $query->where('action', 'like', 'seller.identity.%')
                        ->orWhere('action', 'like', 'seller.business_document.%');
                })
                ->latest()
                ->limit(20)
                ->get()
                ->map(fn (AuditLog $log): array => [
                    'action' => $log->action,
                    'description' => $log->description,
                    'actor' => $log->actor?->name ?? 'System',
                    'created_at' => $log->created_at?->toIso8601String(),
                ])
                ->values(),
        ];
    }

    private function safeRejectionReason(string $reason): string
    {
        $reason = trim(strip_tags($reason));
        $reason = preg_replace('/(?<!\d)(?:\d[ -]?){4,}\d(?!\d)/u', '[redacted]', $reason) ?? $reason;

        return mb_substr($reason, 0, 255);
    }
}
