<?php

namespace App\Http\Controllers\Api\Seller;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\SellerDeliveryArea;
use App\Models\SellerProfile;
use App\Services\ImageUploadService;
use App\Services\OrientalMindoroAddressService;
use App\Services\SystemSettingsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

class FulfillmentSettingsController extends Controller
{
    public function show(
        Request $request,
        SystemSettingsService $systemSettings,
    ): JsonResponse {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $profile = $seller->sellerProfile()->firstOrCreate([]);
        $profile->load('deliveryAreas');
        $supportedPaymentMethods = $this->supportedPaymentMethods();
        $configuredPaymentMethods = array_values(array_intersect(
            $profile->seller_payment_methods ?? ['COD'],
            $supportedPaymentMethods,
        ));
        $configuredPaymentMethods = array_values(array_filter(
            $configuredPaymentMethods,
            fn (string $method): bool => $method === 'COD' || filled($this->qrPath($profile, $method)),
        ));
        $configuredPaymentMethods = array_values(array_unique(['COD', ...$configuredPaymentMethods]));

        return response()->json([
            'settings' => [
                'fulfillment_mode' => $profile->fulfillment_mode ?? 'BOTH',
                'seller_delivery_enabled' => (bool) $profile->seller_delivery_enabled,
                'seller_delivery_pricing_mode' => $profile->seller_delivery_pricing_mode,
                'seller_delivery_starting_fee' => $profile->seller_delivery_starting_fee,
                'seller_delivery_included_km' => $profile->seller_delivery_included_km,
                'seller_delivery_fee_per_km' => $profile->seller_delivery_fee_per_km,
                'seller_delivery_max_km' => $profile->seller_delivery_max_km,
                'seller_payment_methods' => $configuredPaymentMethods,
                'supported_payment_methods' => $supportedPaymentMethods,
                'payment_qr_codes' => [
                    'GCASH' => $profile->gcash_qr_path ? route('seller.payment-qr', ['method' => 'GCASH']) : null,
                    'QRPH' => $profile->qrph_qr_path ? route('seller.payment-qr', ['method' => 'QRPH']) : null,
                ],
                'farmgate_delivery_rates' => [
                    'starting_fee' => $systemSettings->getDecimal('delivery_base_fee'),
                    'included_km' => $systemSettings->getDecimal('delivery_included_km'),
                    'fee_per_km' => $systemSettings->getDecimal('delivery_rate_per_km'),
                    'minimum_fee' => $systemSettings->getDecimal('delivery_min_fee'),
                    'maximum_fee' => $systemSettings->getDecimal('delivery_max_fee'),
                    'maximum_distance_km' => $systemSettings->getDecimal('delivery_distance_limit_km'),
                    'tiered' => $systemSettings->getBoolean('delivery_tiers_enabled'),
                ],
                'delivery_areas' => $profile->deliveryAreas->map(fn (SellerDeliveryArea $area): array => [
                    'id' => $area->id,
                    'area_type' => $area->area_type,
                    'area_code' => $area->area_code,
                    'municipality_code' => $area->municipality_code,
                    'municipality_name' => $area->municipality_name,
                    'area_name' => $area->area_name,
                    'fee' => $area->fee,
                ])->values(),
            ],
        ]);
    }

    public function update(
        Request $request,
        SystemSettingsService $systemSettings,
    ): JsonResponse {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $supportedPaymentMethods = $this->supportedPaymentMethods();
        $data = $request->validate([
            'fulfillment_mode' => ['sometimes', Rule::in(['DELIVERY_ONLY', 'PICKUP_ONLY', 'BOTH'])],
            'seller_delivery_enabled' => ['sometimes', 'boolean'],
            'seller_delivery_pricing_mode' => ['sometimes', 'nullable', Rule::in(['FREE', 'PER_PLACE', 'BY_DISTANCE'])],
            'seller_delivery_starting_fee' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:10000000'],
            'seller_delivery_included_km' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:10000'],
            'seller_delivery_fee_per_km' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:10000000'],
            'seller_delivery_max_km' => ['sometimes', 'nullable', 'numeric', 'gt:0', 'max:10000'],
            'seller_payment_methods' => ['sometimes', 'array', 'min:1', 'max:3'],
            'seller_payment_methods.*' => ['required', 'string', 'distinct', Rule::in($supportedPaymentMethods)],
        ]);

        if (array_key_exists('seller_delivery_pricing_mode', $data) && $data['seller_delivery_pricing_mode'] === null) {
            $data += [
                'seller_delivery_starting_fee' => null,
                'seller_delivery_included_km' => null,
                'seller_delivery_fee_per_km' => null,
                'seller_delivery_max_km' => null,
            ];
        }

        DB::transaction(function () use ($seller, $data, $supportedPaymentMethods): void {
            $profile = $seller->sellerProfile()->lockForUpdate()->firstOrCreate([]);
            $currentMode = array_key_exists('seller_delivery_pricing_mode', $data)
                ? $data['seller_delivery_pricing_mode']
                : $profile->seller_delivery_pricing_mode;
            if (in_array($currentMode, ['FREE', 'PER_PLACE', 'BY_DISTANCE'], true)
                && ! $profile->deliveryAreas()->exists()) {
                throw ValidationException::withMessages([
                    'seller_delivery_pricing_mode' => 'Add at least one eligible delivery area before enabling custom delivery pricing.',
                ]);
            }

            if ($currentMode === 'BY_DISTANCE') {
                $effective = array_merge($profile->only([
                    'seller_delivery_starting_fee',
                    'seller_delivery_included_km',
                    'seller_delivery_fee_per_km',
                ]), $data);
                foreach (['seller_delivery_starting_fee', 'seller_delivery_included_km', 'seller_delivery_fee_per_km'] as $field) {
                    if (! array_key_exists($field, $effective) || $effective[$field] === null) {
                        throw ValidationException::withMessages([
                            $field => 'Set a starting fee, included distance, and fee per kilometer.',
                        ]);
                    }
                }
            }
            if ($currentMode === 'PER_PLACE' && $profile->deliveryAreas()->whereNull('fee')->exists()) {
                throw ValidationException::withMessages([
                    'seller_delivery_pricing_mode' => 'Set a delivery fee for each configured area before enabling per-place pricing.',
                ]);
            }

            $deliveryEnabled = (bool) ($data['seller_delivery_enabled'] ?? $profile->seller_delivery_enabled);
            if ($deliveryEnabled && ! $this->hasConfirmedPickupCoordinates($profile)) {
                throw ValidationException::withMessages([
                    'seller_delivery_enabled' => 'Save a confirmed pickup location before enabling seller delivery.',
                ]);
            }

            $paymentMethods = array_values(array_intersect(
                array_unique(['COD', ...($data['seller_payment_methods'] ?? $profile->seller_payment_methods ?? [])]),
                $supportedPaymentMethods,
            ));
            foreach (['GCASH', 'QRPH'] as $method) {
                if (in_array($method, $paymentMethods, true) && blank($this->qrPath($profile, $method))) {
                    throw ValidationException::withMessages([
                        'seller_payment_methods' => ["Upload a {$method} QR code before enabling this payment method."],
                    ]);
                }
            }
            $data['seller_payment_methods'] = $paymentMethods;
            $profile->forceFill($data)->save();
        });

        return $this->show($request, $systemSettings);
    }

    public function updateAreas(
        Request $request,
        OrientalMindoroAddressService $addresses,
        SystemSettingsService $systemSettings,
    ): JsonResponse {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $data = $request->validate([
            'pricing_mode' => ['sometimes', Rule::in(['FREE', 'PER_PLACE', 'BY_DISTANCE'])],
            'areas' => ['present', 'array', 'max:500'],
            'areas.*.area_type' => ['required', Rule::in(['MUNICIPALITY', 'BARANGAY'])],
            'areas.*.municipality_code' => ['required', 'string', 'regex:/^[0-9]{10}$/'],
            'areas.*.barangay_code' => ['nullable', 'string', 'max:20'],
            'areas.*.fee' => ['nullable', 'numeric', 'min:0', 'max:10000000'],
        ]);
        $targetPricingMode = $data['pricing_mode'] ?? null;

        $resolvedAreas = [];
        $areaKeys = [];
        foreach ($data['areas'] as $index => $area) {
            $municipality = $addresses->municipality($area['municipality_code']);
            if (! $municipality) {
                throw ValidationException::withMessages([
                    "areas.$index.municipality_code" => 'Choose a supported Oriental Mindoro municipality.',
                ]);
            }

            if ($area['area_type'] === 'BARANGAY') {
                if (blank($area['barangay_code'] ?? null)) {
                    throw ValidationException::withMessages([
                        "areas.$index.barangay_code" => 'Choose a barangay in the selected municipality.',
                    ]);
                }
                $resolved = $addresses->validAddress($area['municipality_code'], (string) $area['barangay_code']);
                if (! $resolved) {
                    throw ValidationException::withMessages([
                        "areas.$index.barangay_code" => 'Choose a barangay in the selected municipality.',
                    ]);
                }
                $areaCode = $resolved['barangay']['code'];
                $areaName = $resolved['barangay']['name'];
            } else {
                $areaCode = $municipality['code'];
                $areaName = $municipality['name'];
            }

            $key = $area['area_type'].':'.$areaCode;
            if (isset($areaKeys[$key])) {
                throw ValidationException::withMessages([
                    "areas.$index.area_type" => 'The same delivery area cannot be added twice.',
                ]);
            }
            $areaKeys[$key] = true;
            $resolvedAreas[] = [
                'area_type' => $area['area_type'],
                'area_code' => $areaCode,
                'municipality_code' => $municipality['code'],
                'municipality_name' => $municipality['name'],
                'area_name' => $areaName,
                'fee' => ! array_key_exists('fee', $area)
                    || $area['fee'] === null
                        ? null
                        : number_format((float) $area['fee'], 2, '.', ''),
            ];
        }

        DB::transaction(function () use ($seller, $data, $resolvedAreas, $targetPricingMode): void {
            $lockedProfile = $seller->sellerProfile()->lockForUpdate()->firstOrCreate([]);
            if (($lockedProfile->seller_delivery_pricing_mode !== null || $targetPricingMode !== null)
                && $resolvedAreas === []) {
                throw ValidationException::withMessages([
                    'areas' => 'At least one eligible delivery area is required while custom delivery pricing is enabled.',
                ]);
            }
            if ($lockedProfile->seller_delivery_pricing_mode === 'PER_PLACE' || $targetPricingMode === 'PER_PLACE') {
                foreach ($data['areas'] as $index => $area) {
                    if (! array_key_exists('fee', $area) || $area['fee'] === null) {
                        throw ValidationException::withMessages([
                            "areas.$index.fee" => 'Set a delivery fee for each area.',
                        ]);
                    }
                }
            }
            $lockedProfile->deliveryAreas()->delete();
            if ($resolvedAreas !== []) {
                $lockedProfile->deliveryAreas()->createMany($resolvedAreas);
            }
        });

        return $this->show($request, $systemSettings);
    }

    public function uploadPaymentQr(Request $request, string $method, ImageUploadService $images): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);
        $field = $this->qrField(strtoupper($method));
        $data = $request->validate([
            'qr' => ['required', 'file', 'image', 'mimes:jpeg,jpg,png,webp', 'max:10240'],
        ]);
        /** @var UploadedFile $file */
        $file = $data['qr'];
        $path = $images->storeOptimized($file, 'seller-payment-qrs/'.$seller->id, 'seller_private', 1800, 88);
        $oldPath = null;
        try {
            DB::transaction(function () use ($seller, $field, $path, $method, &$oldPath): void {
                $profile = $seller->sellerProfile()->lockForUpdate()->firstOrCreate([]);
                $oldPath = $profile->{$field};
                $profile->{$field} = $path;
                if ($method === 'GCASH') {
                    $profile->seller_payment_methods = array_values(array_unique([
                        'COD',
                        ...array_filter(
                            $profile->seller_payment_methods ?? [],
                            fn (string $enabled): bool => in_array($enabled, $this->supportedPaymentMethods(), true),
                        ),
                        'GCASH',
                    ]));
                }
                $profile->save();
            });
        } catch (Throwable $exception) {
            $images->deleteEvidence($path, 'seller_private');
            throw $exception;
        }

        $this->deleteUnreferencedQr($oldPath);

        return response()->json([
            'message' => strtoupper($method) === 'GCASH'
                ? 'GCash is now available to buyers at checkout.'
                : 'Payment QR saved. Enable the method in payment settings when you are ready to accept it.',
            'payment_qr_code' => route('seller.payment-qr', ['method' => strtoupper($method)]),
            'settings' => $this->paymentSettings($seller->fresh()->sellerProfile()->firstOrCreate([])),
        ]);
    }

    public function deletePaymentQr(Request $request, string $method): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);
        $field = $this->qrField(strtoupper($method));
        $oldPath = null;
        DB::transaction(function () use ($seller, $field, &$oldPath): void {
            $profile = $seller->sellerProfile()->lockForUpdate()->firstOrCreate([]);
            $oldPath = $profile->{$field};
            $profile->{$field} = null;
            $method = $this->methodForQrField($field);
            $profile->seller_payment_methods = array_values(array_unique([
                'COD',
                ...array_filter(
                    $profile->seller_payment_methods ?? [],
                    fn (string $enabled): bool => $enabled !== $method && in_array($enabled, $this->supportedPaymentMethods(), true),
                ),
            ]));
            $profile->save();
        });
        $this->deleteUnreferencedQr($oldPath);

        return response()->json([
            'message' => 'Payment QR removed and the method disabled for new orders.',
            'settings' => $this->paymentSettings($seller->fresh()->sellerProfile()->firstOrCreate([])),
        ]);
    }

    public function paymentQr(Request $request, string $method): StreamedResponse|Response
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);
        $profile = $seller->sellerProfile()->firstOrFail();
        $path = $profile->{$this->qrField(strtoupper($method))};
        abort_unless(filled($path), 404);
        $disk = Storage::disk('seller_private');
        abort_unless($disk->exists($path), 404);

        return $disk->response(
            $path,
            'seller-payment-qr.webp',
            ['Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff'],
            'inline',
        );
    }

    private function supportedPaymentMethods(): array
    {
        return ['COD', 'GCASH', 'QRPH'];
    }

    private function paymentSettings(SellerProfile $profile): array
    {
        $methods = array_values(array_intersect(
            $profile->seller_payment_methods ?? ['COD'],
            $this->supportedPaymentMethods(),
        ));
        $methods = array_values(array_filter(
            $methods,
            fn (string $method): bool => $method === 'COD' || filled($this->qrPath($profile, $method)),
        ));

        return [
            'seller_payment_methods' => array_values(array_unique(['COD', ...$methods])),
            'supported_payment_methods' => $this->supportedPaymentMethods(),
            'payment_qr_codes' => [
                'GCASH' => $profile->gcash_qr_path ? route('seller.payment-qr', ['method' => 'GCASH']) : null,
                'QRPH' => $profile->qrph_qr_path ? route('seller.payment-qr', ['method' => 'QRPH']) : null,
            ],
        ];
    }

    private function qrField(string $method): string
    {
        return match ($method) {
            'GCASH' => 'gcash_qr_path',
            'QRPH' => 'qrph_qr_path',
            default => abort(404),
        };
    }

    private function methodForQrField(string $field): string
    {
        return match ($field) {
            'gcash_qr_path' => 'GCASH',
            'qrph_qr_path' => 'QRPH',
            default => abort(404),
        };
    }

    private function qrPath(SellerProfile $profile, string $method): ?string
    {
        return match ($method) {
            'GCASH' => $profile->gcash_qr_path,
            'QRPH' => $profile->qrph_qr_path,
            default => null,
        };
    }

    private function deleteUnreferencedQr(?string $path): void
    {
        if (blank($path) || Order::query()->where('payment_qr_path_snapshot', $path)->exists()) {
            return;
        }

        Storage::disk('seller_private')->delete($path);
    }

    private function hasConfirmedPickupCoordinates(SellerProfile $profile): bool
    {
        return $profile->pickup_location_confirmed
            && is_numeric($profile->latitude)
            && is_numeric($profile->longitude)
            && (float) $profile->latitude >= -90
            && (float) $profile->latitude <= 90
            && (float) $profile->longitude >= -180
            && (float) $profile->longitude <= 180
            && ! ((float) $profile->latitude === 0.0 && (float) $profile->longitude === 0.0);
    }
}
