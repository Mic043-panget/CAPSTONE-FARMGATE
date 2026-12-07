<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Facades\Storage;

class SellerProfile extends Model
{
    use HasFactory, \Illuminate\Database\Eloquent\SoftDeletes;

    protected $hidden = ['gcash_qr_path', 'qrph_qr_path'];

    protected $fillable = [
        'business_name',
        'shop_name',
        'shop_description',
        'shop_image_path',
        'shop_banner_path',
        'shop_primary_color',
        'shop_accent_color',
        'opening_hours',
        'away_until',
        'selling_paused_at',
        'closure_requested_at',
        'phone',
        'address',
        'latitude',
        'longitude',
        'pickup_location_confirmed',
        'seller_delivery_enabled',
        'fulfillment_mode',
        'seller_delivery_pricing_mode',
        'seller_delivery_starting_fee',
        'seller_delivery_included_km',
        'seller_delivery_fee_per_km',
        'seller_delivery_max_km',
        'seller_payment_methods',
        'gcash_qr_path',
        'qrph_qr_path',
        'pickup_instructions',
        'pickup_barangay',
        'pickup_city_municipality',
        'pickup_province',
        'is_verified',
        'verification_status',
        'verification_rejection_reason',
        'verification_submitted_at',
        'verification_reviewed_at',
        'verification_reviewer_id',
    ];

    protected function casts(): array
    {
        return [
            'is_verified' => 'boolean',
            'latitude' => 'float',
            'longitude' => 'float',
            'pickup_location_confirmed' => 'boolean',
            'seller_delivery_enabled' => 'boolean',
            'seller_delivery_starting_fee' => 'decimal:2',
            'seller_delivery_included_km' => 'decimal:2',
            'seller_delivery_fee_per_km' => 'decimal:2',
            'seller_delivery_max_km' => 'decimal:2',
            'seller_payment_methods' => 'array',
            'opening_hours' => 'array',
            'away_until' => 'datetime',
            'selling_paused_at' => 'datetime',
            'closure_requested_at' => 'datetime',
            'verification_submitted_at' => 'datetime',
            'verification_reviewed_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function shopImageUrl(?User $seller = null, bool $forOwner = false): ?string
    {
        if (! $this->shop_image_path) {
            return null;
        }

        $seller ??= $this->user;
        if ($seller?->requires_verification_for_publication) {
            return route(
                $forOwner ? 'seller.shop-image.show' : 'seller.shop-image.public',
                $forOwner ? [] : ['seller' => $seller->id],
            );
        }

        return Storage::disk('public')->url($this->shop_image_path);
    }

    public function shopBannerUrl(?User $seller = null, bool $forOwner = false): ?string
    {
        if (! $this->shop_banner_path) {
            return null;
        }

        $seller ??= $this->user;
        if ($seller?->requires_verification_for_publication) {
            return route(
                $forOwner ? 'seller.shop-banner.show' : 'seller.shop-banner.public',
                $forOwner ? [] : ['seller' => $seller->id],
            );
        }

        return Storage::disk('public')->url($this->shop_banner_path);
    }

    public function identityDocument(): HasOne
    {
        return $this->hasOne(SellerIdentityDocument::class);
    }

    public function businessDocument(): HasOne
    {
        return $this->hasOne(SellerBusinessDocument::class);
    }

    public function deliveryAreas(): HasMany
    {
        return $this->hasMany(SellerDeliveryArea::class);
    }

    public function publicPickupLocation(): ?array
    {
        if (! $this->pickup_location_confirmed) {
            return null;
        }

        $municipality = trim((string) $this->pickup_city_municipality);
        $province = trim((string) $this->pickup_province);
        if ($municipality === '' || $province === '') {
            return null;
        }

        return [
            'barangay' => filled($this->pickup_barangay) ? trim((string) $this->pickup_barangay) : null,
            'city_municipality' => $municipality,
            'province' => $province,
        ];
    }
}
