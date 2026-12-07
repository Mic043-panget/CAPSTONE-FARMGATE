<?php

namespace App\Http\Controllers\Api;

use App\Enums\ListingStatus;
use App\Enums\ReviewStatus;
use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\LivestockListing;
use App\Models\Review;
use App\Models\SellerPromotion;
use App\Models\User;
use App\Services\PromotionPricingService;
use App\Services\SystemSettingsService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class PublicSellerShopController extends Controller
{
    public function locations(SystemSettingsService $settings): JsonResponse
    {
        $expirationDays = max(0, $settings->getInt('listing_expiration_days'));
        $publicListings = fn (Builder $query): Builder => $query
            ->publiclyVisible()
            ->where('status', ListingStatus::ACTIVE)
            ->where('quantity', '>', 0)
            ->when($expirationDays > 0, fn (Builder $listings) => $listings->where('created_at', '>=', now()->subDays($expirationDays)));
        $publicPickup = fn (Builder $query): Builder => $query
            ->where('pickup_location_confirmed', true)
            ->whereNotNull('latitude')
            ->whereNotNull('longitude')
            ->whereBetween('latitude', [-90, 90])
            ->whereBetween('longitude', [-180, 180])
            ->where(fn (Builder $coordinates) => $coordinates->where('latitude', '!=', 0)->orWhere('longitude', '!=', 0))
            ->whereNotNull('pickup_city_municipality')
            ->whereNotNull('pickup_province');

        $sellers = User::query()
            ->publiclyVisible()
            ->whereHas('sellerProfile', $publicPickup)
            ->with(['sellerProfile'])
            ->withCount(['livestockListings as available_listings_count' => $publicListings])
            ->orderBy('id')
            ->get(['id', 'name', 'requires_verification_for_publication']);
        $sellerIds = $sellers->modelKeys();

        $categoriesBySeller = empty($sellerIds)
            ? collect()
            : LivestockListing::query()
                ->publiclyVisible()
                ->whereIn('seller_id', $sellerIds)
                ->where('status', ListingStatus::ACTIVE)
                ->where('quantity', '>', 0)
                ->when($expirationDays > 0, fn (Builder $query) => $query->where('created_at', '>=', now()->subDays($expirationDays)))
                ->join('categories', 'categories.id', '=', 'livestock_listings.category_id')
                ->select('livestock_listings.seller_id', 'categories.id', 'categories.name')
                ->distinct()
                ->orderBy('categories.name')
                ->get()
                ->groupBy('seller_id');

        $farms = $sellers->map(function (User $seller) use ($categoriesBySeller): array {
            $profile = $seller->sellerProfile;
            $publicLocation = $profile?->publicPickupLocation();
            if (! $profile || ! $publicLocation) {
                return [];
            }

            $isAway = $profile->away_until?->isFuture() ?? false;
            $availability = $profile->shop_status !== 'OPEN'
                ? 'NOT_ACCEPTING_ORDERS'
                : ($isAway ? 'AWAY' : 'OPEN');
            $farmName = trim((string) ($profile->shop_name ?: $profile->business_name ?: $seller->name));

            return [
                'id' => $seller->id,
                'name' => $farmName !== '' ? $farmName : 'Farm',
                'shop_image_url' => $profile->shopImageUrl($seller),
                'latitude' => (float) $profile->latitude,
                'longitude' => (float) $profile->longitude,
                'location_type' => 'CONFIRMED_PICKUP',
                'location' => $publicLocation,
                'availability' => $availability,
                'away_until' => $isAway ? $profile->away_until?->toIso8601String() : null,
                'available_listings_count' => (int) $seller->available_listings_count,
                'categories' => ($categoriesBySeller->get($seller->id) ?? collect())
                    ->map(fn ($category): array => [
                        'id' => (int) $category->id,
                        'name' => $category->name,
                    ])->values(),
            ];
        })->filter()->values();

        return response()->json(['farms' => $farms]);
    }

    public function show(Request $request, User $seller, SystemSettingsService $settings, PromotionPricingService $pricing): JsonResponse
    {
        abort_unless($seller->role === Role::SELLER, 404);
        abort_unless($seller->isPubliclyVisibleSeller(), 404);
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'category_id' => ['nullable', 'integer', 'min:1'],
            'sort' => ['nullable', Rule::in(['newest', 'oldest', 'price_asc', 'price_desc', 'popular'])],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $expirationDays = max(0, $settings->getInt('listing_expiration_days'));
        $listings = LivestockListing::query()
            ->withMarketplaceMetrics()
            ->with(['category:id,name,slug', 'images:id,listing_id,url,alt_text'])
            ->publiclyVisible()
            ->where('seller_id', $seller->id)
            ->where('status', ListingStatus::ACTIVE)
            ->where('quantity', '>', 0)
            ->when($expirationDays > 0, fn (Builder $query) => $query->where('created_at', '>=', now()->subDays($expirationDays)))
            ->when(isset($filters['category_id']), fn (Builder $query) => $query->where('category_id', $filters['category_id']))
            ->when(filled($filters['search'] ?? null), function (Builder $query) use ($filters): void {
                $term = trim($filters['search']);
                $query->where(function (Builder $search) use ($term): void {
                    $search->where('name', 'like', "%{$term}%")
                        ->orWhere('breed', 'like', "%{$term}%")
                        ->orWhere('description', 'like', "%{$term}%");
                });
            });

        if (($filters['sort'] ?? 'newest') === 'popular') {
            $listings->withCount('interests');
        }
        match ($filters['sort'] ?? 'newest') {
            'oldest' => $listings->orderBy('created_at')->orderBy('id'),
            'price_asc' => $listings->orderByRaw('COALESCE(price_per_head, price_per_kilo) ASC')->orderByDesc('id'),
            'price_desc' => $listings->orderByRaw('COALESCE(price_per_head, price_per_kilo) DESC')->orderByDesc('id'),
            'popular' => $listings->orderByDesc('interests_count')->orderByDesc('created_at')->orderByDesc('id'),
            default => $listings->latest()->orderByDesc('id'),
        };
        $listings = $listings->paginate(12)->withQueryString();
        $pricing->attach($listings->getCollection());

        $promotionsQuery = SellerPromotion::query()
            ->where('seller_id', $seller->id)
            ->where('status', 'ACTIVE')
            ->where('ends_at', '>=', now())
            ->where(function (Builder $scope) use ($seller, $expirationDays): void {
                $scope->where(function (Builder $all) use ($seller, $expirationDays): void {
                    $all->where('applies_to_all', true)
                        ->whereExists(function ($eligible) use ($seller, $expirationDays): void {
                            $eligible->selectRaw('1')
                                ->from('livestock_listings')
                                ->whereColumn('livestock_listings.seller_id', 'seller_promotions.seller_id')
                                ->where('livestock_listings.seller_id', $seller->id)
                                ->where('livestock_listings.status', ListingStatus::ACTIVE->value)
                                ->where('livestock_listings.quantity', '>', 0)
                                ->whereNull('livestock_listings.deleted_at')
                                ->when($expirationDays > 0, fn ($query) => $query->where('livestock_listings.created_at', '>=', now()->subDays($expirationDays)));
                        });
                })->orWhere(function (Builder $selected) use ($seller, $expirationDays): void {
                    $selected->where('applies_to_all', false)
                        ->whereExists(function ($eligible) use ($seller, $expirationDays): void {
                            $eligible->selectRaw('1')
                                ->from('seller_promotion_listings')
                                ->join('livestock_listings', 'livestock_listings.id', '=', 'seller_promotion_listings.listing_id')
                                ->whereColumn('seller_promotion_listings.promotion_id', 'seller_promotions.id')
                                ->where('livestock_listings.seller_id', $seller->id)
                                ->where('livestock_listings.status', ListingStatus::ACTIVE->value)
                                ->where('livestock_listings.quantity', '>', 0)
                                ->whereNull('livestock_listings.deleted_at')
                                ->when($expirationDays > 0, fn ($query) => $query->where('livestock_listings.created_at', '>=', now()->subDays($expirationDays)));
                        });
                });
            })
            ->with('seller:id,name')
            ->orderBy('starts_at')
            ->orderBy('id')
            ->get()
            ->map(fn (SellerPromotion $promotion): array => [
                'id' => $promotion->id,
                'name' => $promotion->name,
                'description' => $promotion->description,
                'image_url' => $promotion->image_url,
                'discount_type' => $promotion->discount_type,
                'discount_value' => $promotion->discount_value,
                'starts_at' => $promotion->starts_at->toIso8601String(),
                'ends_at' => $promotion->ends_at->toIso8601String(),
                'status' => $promotion->starts_at->gt(now()) ? 'SCHEDULED' : 'ACTIVE',
            ])->values();

        $reviewsQuery = Review::query()
            ->where('seller_id', $seller->id)
            ->where('status', ReviewStatus::PUBLISHED);
        $reviews = (clone $reviewsQuery)
            ->with('buyer:id,name')
            ->latest()
            ->paginate(6, ['id', 'buyer_id', 'rating', 'comment', 'created_at'], 'reviews_page')
            ->withQueryString();
        $reviews->getCollection()->transform(fn (Review $review): array => [
            'reference' => $review->review_reference,
            'rating' => $review->rating,
            'comment' => $review->comment,
            'buyer_name' => $review->buyer?->name ?? 'Buyer',
            'created_at' => $review->created_at?->toIso8601String(),
        ]);

        $profile = $seller->sellerProfile()->first([
            'business_name',
            'shop_name',
            'shop_description',
            'shop_image_path',
            'opening_hours',
            'away_until',
            'is_verified',
            'verification_status',
            'selling_paused_at',
            'pickup_location_confirmed',
            'pickup_barangay',
            'pickup_city_municipality',
            'pickup_province',
        ]);
        foreach ($listings->getCollection() as $listing) {
            $listing->normalizeMarketplaceMetrics();
            $listing->setAttribute('public_pickup_location', $profile?->publicPickupLocation());
        }
        $categories = LivestockListing::query()
            ->join('categories', 'categories.id', '=', 'livestock_listings.category_id')
            ->whereHas('seller', fn (Builder $sellerQuery) => $sellerQuery->publiclyVisible())
            ->where('livestock_listings.seller_id', $seller->id)
            ->where('livestock_listings.status', ListingStatus::ACTIVE)
            ->where('livestock_listings.quantity', '>', 0)
            ->when($expirationDays > 0, fn (Builder $query) => $query->where('livestock_listings.created_at', '>=', now()->subDays($expirationDays)))
            ->select('categories.id', 'categories.name', 'categories.slug')
            ->distinct()
            ->orderBy('categories.name')
            ->get();
        $viewer = $request->user();
        $following = $viewer?->role === Role::BUYER
            && DB::table('seller_shop_followers')->where('seller_id', $seller->id)->where('buyer_id', $viewer->id)->exists();
        $announcements = DB::table('seller_announcements')
            ->where('seller_id', $seller->id)
            ->where('publication_status', 'PUBLISHED')
            ->whereNotNull('published_at')
            ->orderByDesc('published_at')
            ->limit(20)
            ->get(['id', 'title', 'message', 'published_at']);

        return response()->json([
            'seller' => [
                'id' => $seller->id,
                'name' => $seller->name,
                'business_name' => $profile?->business_name,
                'shop_name' => $profile?->shop_name,
                'shop_description' => $profile?->shop_description,
                'shop_image_url' => $profile?->shopImageUrl($seller),
                'shop_banner_url' => $profile?->shopBannerUrl($seller),
                'shop_primary_color' => $profile?->shop_primary_color,
                'shop_accent_color' => $profile?->shop_accent_color,
                'is_verified' => $profile?->verification_status === 'VERIFIED' && (bool) $profile->is_verified,
                'away_until' => $profile?->away_until?->isFuture() ? $profile->away_until->setTimezone('Asia/Manila')->toIso8601String() : null,
                'opening_hours' => $profile?->opening_hours ?? [],
                'followers_count' => DB::table('seller_shop_followers')->where('seller_id', $seller->id)->count(),
                'is_following' => $following,
            ],
            'listings' => $listings,
            'categories' => $categories,
            'promotions' => $promotionsQuery,
            'announcements' => $announcements,
            'rating_average' => round((float) ((clone $reviewsQuery)->avg('rating') ?? 0), 1),
            'review_count' => (clone $reviewsQuery)->count(),
            'reviews' => $reviews,
        ]);
    }
}
