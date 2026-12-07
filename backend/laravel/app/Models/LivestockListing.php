<?php

namespace App\Models;

use App\Enums\ListingStatus;
use App\Enums\OrderStatus;
use App\Enums\PricingType;
use App\Enums\ReviewStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Facades\DB;

class LivestockListing extends Model
{
    use HasFactory, \Illuminate\Database\Eloquent\SoftDeletes;

    protected $fillable = [
        'seller_id', 'category_id', 'name', 'breed', 'sex', 'age_months', 'estimated_weight_kg',
        'quantity', 'description', 'pickup_location', 'health_information',
        'vaccination_information', 'pricing_type', 'price_per_kilo', 'price_per_head',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'pricing_type' => PricingType::class,
            'status' => ListingStatus::class,
            'estimated_weight_kg' => 'decimal:2',
            'price_per_kilo' => 'decimal:2',
            'price_per_head' => 'decimal:2',
        ];
    }

    public function seller(): BelongsTo
    {
        return $this->belongsTo(User::class, 'seller_id');
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    public function images(): HasMany
    {
        return $this->hasMany(ProductImage::class, 'listing_id');
    }

    public function moderationAttempts(): HasMany
    {
        return $this->hasMany(ListingModerationAttempt::class, 'listing_id');
    }

    public function latestModerationAttempt(): HasOne
    {
        return $this->hasOne(ListingModerationAttempt::class, 'listing_id')->latestOfMany('id');
    }

    public function interests(): HasMany
    {
        return $this->hasMany(Interest::class);
    }

    public function scopeWithMarketplaceMetrics(Builder $query): Builder
    {
        if ($query->getQuery()->columns === null) {
            $query->select('livestock_listings.*');
        }

        $completedOrders = DB::table('order_items')
            ->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->whereColumn('order_items.listing_id', 'livestock_listings.id')
            ->whereNull('order_items.deleted_at')
            ->whereNull('orders.deleted_at')
            ->where('orders.status', OrderStatus::COMPLETED->value)
            ->selectRaw('COUNT(DISTINCT orders.id)');

        $publishedReviews = DB::table('reviews')
            ->where('reviews.status', ReviewStatus::PUBLISHED->value)
            ->whereNull('reviews.deleted_at')
            ->where(function ($reviewQuery): void {
                $reviewQuery->whereColumn('reviews.listing_id', 'livestock_listings.id')
                    ->orWhere(function ($legacyQuery): void {
                        $legacyQuery->whereNull('reviews.listing_id')
                            ->whereExists(function ($orderItems): void {
                                $orderItems->selectRaw('1')
                                    ->from('order_items')
                                    ->join('orders', 'orders.id', '=', 'order_items.order_id')
                                    ->whereColumn('order_items.order_id', 'reviews.order_id')
                                    ->whereColumn('order_items.listing_id', 'livestock_listings.id')
                                    ->whereNull('order_items.deleted_at')
                                    ->whereNull('orders.deleted_at');
                            });
                    });
            });

        return $query
            ->selectSub($completedOrders, 'completed_orders_count')
            ->selectSub((clone $publishedReviews)->selectRaw('COUNT(*)'), 'review_count')
            ->selectSub((clone $publishedReviews)->selectRaw('AVG(reviews.rating)'), 'rating_average');
    }

    public function scopePubliclyVisible(Builder $query): Builder
    {
        return $query->whereHas('seller', fn (Builder $seller) => $seller->publiclyVisible());
    }

    public function isPubliclyVisible(): bool
    {
        return $this->seller?->isPubliclyVisibleSeller() ?? false;
    }

    public function normalizeMarketplaceMetrics(): void
    {
        $this->setAttribute('completed_orders_count', (int) $this->completed_orders_count);
        $this->setAttribute('review_count', (int) $this->review_count);
        $this->setAttribute(
            'rating_average',
            $this->rating_average === null ? null : round((float) $this->rating_average, 1),
        );
    }
}
