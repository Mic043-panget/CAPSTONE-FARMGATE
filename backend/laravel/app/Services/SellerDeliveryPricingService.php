<?php

namespace App\Services;

use App\Models\SellerDeliveryArea;
use App\Models\SellerProfile;
use Illuminate\Support\Collection;
use Illuminate\Validation\ValidationException;

class SellerDeliveryPricingService
{
    public function quote(
        SellerProfile $profile,
        array $buyerLocation,
        float $distanceKm,
        float $subtotal,
        SystemSettingsService $settings,
    ): float {
        $mode = $profile->seller_delivery_pricing_mode;
        if ($mode === null) {
            return $settings->deliveryFee($distanceKm, $subtotal);
        }

        $areas = $profile->deliveryAreas()->get();
        $area = $this->matchingArea($areas, $buyerLocation);
        if (! $area) {
            throw ValidationException::withMessages([
                'delivery_location' => 'This seller does not deliver to the selected municipality or barangay.',
            ]);
        }

        if ($mode === 'FREE') {
            return 0.0;
        }
        if ($mode === 'PER_PLACE') {
            if ($area->fee === null) {
                throw ValidationException::withMessages([
                    'delivery_location' => 'This seller has not configured a delivery fee for the selected area.',
                ]);
            }

            return round((float) $area->fee, 2);
        }
        if ($mode !== 'BY_DISTANCE') {
            throw new \UnexpectedValueException('The seller delivery pricing mode is invalid.');
        }

        $maximumDistance = (float) ($profile->seller_delivery_max_km ?? 0);
        if ($maximumDistance > 0 && $distanceKm > $maximumDistance) {
            throw ValidationException::withMessages([
                'delivery_location' => 'The requested delivery distance exceeds this seller’s configured limit.',
            ]);
        }

        $startingFee = (float) $profile->seller_delivery_starting_fee;
        $includedDistance = (float) $profile->seller_delivery_included_km;
        $perKilometer = (float) $profile->seller_delivery_fee_per_km;
        if ($profile->seller_delivery_starting_fee === null
            || $profile->seller_delivery_included_km === null
            || $profile->seller_delivery_fee_per_km === null) {
            throw ValidationException::withMessages([
                'delivery_location' => 'This seller’s distance-based delivery fee is incomplete.',
            ]);
        }

        return round($startingFee + max(0, $distanceKm - $includedDistance) * $perKilometer, 2);
    }

    /**
     * Barangay-specific records take precedence over municipality-wide records.
     *
     * @param  Collection<int, SellerDeliveryArea>  $areas
     */
    private function matchingArea(Collection $areas, array $buyerLocation): ?SellerDeliveryArea
    {
        $municipality = $this->normalize($buyerLocation['city_municipality'] ?? $buyerLocation['municipality'] ?? '');
        $barangay = $this->normalize($buyerLocation['barangay'] ?? '');
        $province = $this->normalize($buyerLocation['province'] ?? '');
        if ($municipality === '' || $province !== 'oriental mindoro') {
            return null;
        }

        if ($barangay !== '') {
            $barangayArea = $areas->first(fn (SellerDeliveryArea $area): bool => $area->area_type === 'BARANGAY'
                && $this->normalize($area->municipality_name) === $municipality
                && $this->normalize($area->area_name) === $barangay);
            if ($barangayArea) {
                return $barangayArea;
            }
        }

        return $areas->first(fn (SellerDeliveryArea $area): bool => $area->area_type === 'MUNICIPALITY'
            && $this->normalize($area->area_name) === $municipality);
    }

    private function normalize(string $value): string
    {
        return mb_strtolower(trim($value));
    }
}
