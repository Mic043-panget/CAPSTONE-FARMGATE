<?php

namespace App\Http\Controllers\Api;

use App\Enums\ListingStatus;
use App\Enums\PricingType;
use App\Enums\ReviewStatus;
use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Jobs\ModerateListing;
use App\Models\BuyerAddress;
use App\Models\Category;
use App\Models\LivestockListing;
use App\Models\Review;
use App\Models\User;
use App\Rules\ValidFarmgateImage;
use App\Services\DeliveryDistanceService;
use App\Services\ImageUploadService;
use App\Services\PromotionPricingService;
use App\Services\SellerPickupLocationService;
use App\Services\SystemSettingsService;
use App\Support\LivestockCategorySynonyms;
use App\Support\SellerInventoryListingKey;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ListingController extends Controller
{
    private const MARKETPLACE_SEARCH_STOP_WORDS = [
        'a', 'an', 'and', 'are', 'at', 'above', 'below', 'by', 'for', 'from', 'in',
        'is', 'less', 'more', 'of', 'old', 'or', 'over', 'per', 'the', 'than', 'to',
        'under', 'with', 'available', 'head', 'kg', 'kilo', 'kilos', 'kilogram',
        'kilograms', 'month', 'months', 'year', 'years',
    ];

    public function index(Request $request, SystemSettingsService $settings, PromotionPricingService $promotionPricing): JsonResponse
    {
        abort_unless(
            ! $request->isMethod('GET') || (! $request->query->has('near_lat') && ! $request->query->has('near_lng')),
            422,
            'Nearby search coordinates must be sent in the request body.',
        );
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:120'],
            'category_id' => ['nullable', 'integer', 'min:1'],
            'sex' => ['nullable', 'in:male,female'],
            'min_age_months' => ['nullable', 'integer', 'min:0', 'max:600'],
            'max_age_months' => ['nullable', 'integer', 'min:0', 'max:600'],
            'min_price' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'max_price' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'min_estimated_weight_kg' => ['nullable', 'numeric', 'gt:0', 'max:1000000'],
            'max_estimated_weight_kg' => ['nullable', 'numeric', 'gt:0', 'max:1000000'],
            'min_quantity' => ['nullable', 'numeric', 'gt:0', 'max:1000000'],
            'max_quantity' => ['nullable', 'numeric', 'gt:0', 'max:1000000'],
            'quantity_unit' => ['nullable', Rule::in(['HEAD', 'KG'])],
            'quantity_intent' => ['nullable', Rule::in(['ORDER', 'AVAILABLE'])],
            'pricing_type' => ['nullable', Rule::in(array_map(static fn (PricingType $type): string => $type->value, PricingType::cases()))],
            'near_lat' => ['nullable', 'numeric', 'between:-90,90'],
            'near_lng' => ['nullable', 'numeric', 'between:-180,180'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:20'],
        ]);
        abort_unless(isset($filters['near_lat']) === isset($filters['near_lng']), 422, 'Both nearby coordinates are required.');
        abort_unless(
            (! isset($filters['min_quantity']) && ! isset($filters['max_quantity']))
                || isset($filters['quantity_unit']),
            422,
            'A stock quantity unit is required.',
        );
        foreach ([
            ['min_age_months', 'max_age_months'],
            ['min_price', 'max_price'],
            ['min_estimated_weight_kg', 'max_estimated_weight_kg'],
            ['min_quantity', 'max_quantity'],
        ] as [$minimumKey, $maximumKey]) {
            if (isset($filters[$minimumKey], $filters[$maximumKey]) && $filters[$minimumKey] > $filters[$maximumKey]) {
                abort(422, 'The maximum value must be at least the minimum value.');
            }
        }
        $query = LivestockListing::query()
            ->withMarketplaceMetrics()
            ->with(['category', 'images', 'seller:id,name,requires_verification_for_publication', 'seller.sellerProfile:user_id,shop_name,business_name,shop_description,shop_image_path,is_verified,verification_status,selling_paused_at,away_until,opening_hours,pickup_location_confirmed,pickup_barangay,pickup_city_municipality,pickup_province'])
            ->publiclyVisible()
            ->where('status', ListingStatus::ACTIVE);
        if ($request->boolean('promotions')) {
            $now = now();
            $query->whereExists(function ($promotionQuery) use ($now): void {
                $promotionQuery->selectRaw('1')
                    ->from('seller_promotions')
                    ->whereColumn('seller_promotions.seller_id', 'livestock_listings.seller_id')
                    ->where('seller_promotions.status', 'ACTIVE')
                    ->where('seller_promotions.starts_at', '<=', $now)
                    ->where('seller_promotions.ends_at', '>=', $now)
                    ->where(function ($scopeQuery): void {
                        $scopeQuery->where('seller_promotions.applies_to_all', true)
                            ->orWhereExists(function ($selectedQuery): void {
                                $selectedQuery->selectRaw('1')
                                    ->from('seller_promotion_listings')
                                    ->whereColumn('seller_promotion_listings.promotion_id', 'seller_promotions.id')
                                    ->whereColumn('seller_promotion_listings.listing_id', 'livestock_listings.id');
                            });
                    });
            });
        }

        $expirationDays = max(0, $settings->getInt('listing_expiration_days'));
        if ($expirationDays > 0) {
            $query->where('created_at', '>=', now()->subDays($expirationDays));
        }

        if (filled($filters['q'] ?? null)) {
            $term = trim($filters['q']);
            $tokens = preg_split('/[^\p{L}\p{N}]+/u', mb_strtolower($term), -1, PREG_SPLIT_NO_EMPTY) ?: [];
            $terms = array_values(array_unique(array_filter(
                $tokens,
                static fn (string $token): bool => mb_strlen($token) > 1
                    && ! in_array($token, self::MARKETPLACE_SEARCH_STOP_WORDS, true),
            )));
            if ($terms === []) {
                $terms = [$term];
            }
            if (preg_match('/\bper\s+(?:heads?|animals?)\b|\/\s*(?:heads?|animals?)\b/iu', $term) === 1) {
                $terms[] = PricingType::PER_HEAD->value;
            }
            if (preg_match('/\bper\s+(?:kgs?|kilos?|kilograms?)\b|\/\s*(?:kgs?|kilos?)\b/iu', $term) === 1) {
                $terms[] = PricingType::PER_KILO->value;
            }
            $terms = array_values(array_unique($terms));
            $terms = LivestockCategorySynonyms::expandSearchTerms($terms);

            $query->where(function ($listingQuery) use ($terms, $promotionPricing): void {
                foreach ($terms as $searchTerm) {
                    $pattern = "%{$searchTerm}%";
                    $listingQuery->orWhere(function ($matchingTerm) use ($pattern, $promotionPricing): void {
                        $matchingTerm->where('name', 'like', $pattern)
                            ->orWhere('breed', 'like', $pattern)
                            ->orWhere('description', 'like', $pattern)
                            ->orWhere('sex', 'like', $pattern)
                            ->orWhere('age_months', 'like', $pattern)
                            ->orWhere('estimated_weight_kg', 'like', $pattern)
                            ->orWhere('quantity', 'like', $pattern)
                            ->orWhere('pricing_type', 'like', $pattern)
                            ->orWhere('price_per_head', 'like', $pattern)
                            ->orWhere('price_per_kilo', 'like', $pattern)
                            ->orWhere('pickup_location', 'like', $pattern)
                            ->orWhere('health_information', 'like', $pattern)
                            ->orWhere('vaccination_information', 'like', $pattern)
                            ->orWhereHas('category', fn ($categoryQuery) => $categoryQuery->where('name', 'like', $pattern));
                        $promotionPricing->whereCurrentPriceContains($matchingTerm, $pattern);
                    });
                }
            });
        }

        if (filled($filters['category_id'] ?? null)) {
            $query->where('category_id', (int) $filters['category_id']);
        }

        if (filled($filters['sex'] ?? null)) {
            $query->whereRaw('LOWER(sex) = ?', [$filters['sex']]);
        }

        if (filled($filters['min_age_months'] ?? null)) {
            $query->where('age_months', '>=', (int) $filters['min_age_months']);
        }

        if (filled($filters['max_age_months'] ?? null)) {
            $query->where('age_months', '<=', (int) $filters['max_age_months']);
        }

        if (filled($filters['min_estimated_weight_kg'] ?? null)) {
            $query->where('estimated_weight_kg', '>=', (float) $filters['min_estimated_weight_kg']);
        }

        if (filled($filters['max_estimated_weight_kg'] ?? null)) {
            $query->where('estimated_weight_kg', '<=', (float) $filters['max_estimated_weight_kg']);
        }

        if (filled($filters['pricing_type'] ?? null)) {
            $pricingType = $filters['pricing_type'];
            abort_unless(in_array($pricingType, array_map(fn (PricingType $type): string => $type->value, PricingType::cases()), true), 422);
            $query->where('pricing_type', $pricingType);
        }

        if (filled($filters['quantity_unit'] ?? null)) {
            $query->where('pricing_type', $filters['quantity_unit'] === 'HEAD' ? PricingType::PER_HEAD : PricingType::PER_KILO);
            if (filled($filters['min_quantity'] ?? null)) {
                $query->where('quantity', '>=', (float) $filters['min_quantity']);
            }
            if (($filters['quantity_intent'] ?? null) === 'AVAILABLE' && filled($filters['max_quantity'] ?? null)) {
                $query->where('quantity', '<=', (float) $filters['max_quantity']);
            }
        }

        $promotionPricing->filterListingsByCurrentPrice(
            $query,
            isset($filters['min_price']) ? (float) $filters['min_price'] : null,
            isset($filters['max_price']) ? (float) $filters['max_price'] : null,
            $filters['pricing_type'] ?? null,
        );

        $nearby = isset($filters['near_lat'], $filters['near_lng']);
        if ($nearby) {
            $latitude = (float) $filters['near_lat'];
            $longitude = (float) $filters['near_lng'];
            $query->join('seller_profiles as nearby_seller_profile', 'nearby_seller_profile.user_id', '=', 'livestock_listings.seller_id')
                ->where('nearby_seller_profile.pickup_location_confirmed', true)
                ->whereNull('nearby_seller_profile.deleted_at')
                ->whereBetween('nearby_seller_profile.latitude', [-90, 90])
                ->whereBetween('nearby_seller_profile.longitude', [-180, 180])
                ->where(function ($locationQuery): void {
                    $locationQuery->where('nearby_seller_profile.latitude', '!=', 0)
                        ->orWhere('nearby_seller_profile.longitude', '!=', 0);
                })
                ->orderByRaw(
                    '(2 - 2 * (SIN(RADIANS(?)) * SIN(RADIANS(nearby_seller_profile.latitude)) '
                    .' + COS(RADIANS(?)) * COS(RADIANS(nearby_seller_profile.latitude)) '
                    .' * COS(RADIANS(nearby_seller_profile.longitude) - RADIANS(?)))) ASC',
                    [$latitude, $latitude, $longitude],
                );
        }

        $sort = strtolower((string) ($request->input('sort', 'newest')));
        $allowedSorts = ['newest', 'oldest', 'price_asc', 'price_desc', 'popular'];
        abort_unless(in_array($sort, $allowedSorts, true), 422);

        if ($sort === 'popular') {
            $query->withCount('interests');
        }

        match ($sort) {
            'newest' => $query->orderByDesc('livestock_listings.created_at')->orderByDesc('livestock_listings.id'),
            'oldest' => $query->orderBy('livestock_listings.created_at')->orderBy('livestock_listings.id'),
            'price_asc' => $query->orderByRaw('COALESCE(livestock_listings.price_per_head, livestock_listings.price_per_kilo) ASC')->orderByDesc('livestock_listings.id'),
            'price_desc' => $query->orderByRaw('COALESCE(livestock_listings.price_per_head, livestock_listings.price_per_kilo) DESC')->orderByDesc('livestock_listings.id'),
            'popular' => $query->orderByDesc('interests_count')->orderByDesc('livestock_listings.created_at')->orderByDesc('livestock_listings.id'),
        };

        $listings = $query->paginate((int) ($filters['per_page'] ?? 15))->appends($request->except(['near_lat', 'near_lng']));
        $this->attachSellerPublicProfiles($listings->getCollection());
        $promotionPricing->attach($listings->getCollection());

        return response()->json($listings);
    }

    public function deliveryEstimates(Request $request, DeliveryDistanceService $deliveryDistance): JsonResponse
    {
        abort_unless($request->user()?->role === Role::BUYER, 403);
        $input = $request->validate([
            'address_id' => ['required', 'integer', 'min:1'],
            'listing_ids' => ['required', 'array', 'min:1', 'max:80'],
            'listing_ids.*' => ['required', 'integer', 'distinct', 'min:1'],
        ]);
        $address = BuyerAddress::query()
            ->where('user_id', $request->user()->id)
            ->whereKey($input['address_id'])
            ->firstOrFail();

        $buyerLocation = [
            'latitude' => $address->latitude,
            'longitude' => $address->longitude,
        ];
        abort_unless(
            is_numeric($buyerLocation['latitude'])
                && is_numeric($buyerLocation['longitude'])
                && is_finite((float) $buyerLocation['latitude'])
                && is_finite((float) $buyerLocation['longitude'])
                && abs((float) $buyerLocation['latitude']) <= 90
                && abs((float) $buyerLocation['longitude']) <= 180
                && ((float) $buyerLocation['latitude'] !== 0.0 || (float) $buyerLocation['longitude'] !== 0.0),
            422,
            'Your saved delivery address needs a valid map pin before a road estimate can be shown.',
        );

        $listings = LivestockListing::query()
            ->publiclyVisible()
            ->whereIn('id', $input['listing_ids'])
            ->where('status', ListingStatus::ACTIVE)
            ->with('seller.sellerProfile:user_id,pickup_location_confirmed,latitude,longitude')
            ->get();
        $origins = [];
        foreach ($listings as $listing) {
            $profile = $listing->seller?->sellerProfile;
            if ($profile?->pickup_location_confirmed) {
                $origins[$listing->id] = [
                    'latitude' => $profile->latitude,
                    'longitude' => $profile->longitude,
                ];
            }
        }

        $routes = $deliveryDistance->calculateMany($origins, $buyerLocation);
        $estimates = [];
        foreach ($input['listing_ids'] as $listingId) {
            $estimates[$listingId] = $routes[$listingId] ?? null;
        }

        return response()->json(['estimates' => $estimates]);
    }

    public function show(LivestockListing $listing, SystemSettingsService $settings, PromotionPricingService $promotionPricing): JsonResponse
    {
        abort_unless($listing->status === ListingStatus::ACTIVE, 404);
        abort_unless($listing->isPubliclyVisible(), 404);

        $expirationDays = max(0, $settings->getInt('listing_expiration_days'));
        if ($expirationDays > 0 && $listing->created_at->lt(now()->subDays($expirationDays))) {
            abort(404);
        }

        $listing = LivestockListing::query()
            ->withMarketplaceMetrics()
            ->with(['category', 'images', 'seller:id,name,requires_verification_for_publication', 'seller.sellerProfile:user_id,shop_name,business_name,shop_description,shop_image_path,is_verified,verification_status,selling_paused_at,away_until,opening_hours,pickup_location_confirmed,pickup_barangay,pickup_city_municipality,pickup_province'])
            ->publiclyVisible()
            ->whereKey($listing->id)
            ->firstOrFail();
        $related = LivestockListing::query()
            ->withMarketplaceMetrics()
            ->with(['category', 'images', 'seller:id,name,requires_verification_for_publication', 'seller.sellerProfile:user_id,shop_name,business_name,shop_description,shop_image_path,is_verified,verification_status,selling_paused_at,away_until,opening_hours,pickup_location_confirmed,pickup_barangay,pickup_city_municipality,pickup_province'])
            ->publiclyVisible()
            ->where('status', ListingStatus::ACTIVE)
            ->where('category_id', $listing->category_id)
            ->whereKeyNot($listing->id)
            ->latest()
            ->limit(4)
            ->get();
        $this->attachSellerPublicProfiles(collect([$listing])->concat($related));
        $promotionPricing->attach(collect([$listing])->concat($related));
        $reviewQuery = Review::query()
            ->where('status', ReviewStatus::PUBLISHED)
            ->where(function ($query) use ($listing): void {
                $query->where('listing_id', $listing->id)
                    ->orWhere(function ($legacy) use ($listing): void {
                        $legacy->whereNull('listing_id')
                            ->whereHas('order.items', fn ($items) => $items->where('listing_id', $listing->id));
                    });
            });
        $reviews = (clone $reviewQuery)
            ->with(['buyer:id,name', 'media:id,review_id,mime_type,original_name'])
            ->latest()
            ->limit(12)
            ->get()
            ->map(fn (Review $review): array => [
                'id' => $review->id,
                'rating' => $review->rating,
                'comment' => $review->comment,
                'buyer_name' => $review->buyer?->name ?? 'Buyer',
                'created_at' => $review->created_at,
                'media' => $review->media->map(fn ($media): array => [
                    'id' => $media->id,
                    'mime_type' => $media->mime_type,
                    'url' => route('review-media.public', ['media' => $media->id]),
                ])->all(),
            ]);

        return response()->json([
            'listing' => $listing,
            'related' => $related,
            'rating_average' => round((float) ((clone $reviewQuery)->avg('rating') ?? 0), 1),
            'review_count' => (clone $reviewQuery)->count(),
            'reviews' => $reviews,
        ]);
    }

    /**
     * Add only approved public shop fields to the already constrained seller relation.
     *
     * @param  Collection<int, LivestockListing>  $listings
     */
    private function attachSellerPublicProfiles(Collection $listings): void
    {
        foreach ($listings as $listing) {
            $listing->normalizeMarketplaceMetrics();
            $seller = $listing->seller;
            if (! $seller) {
                continue;
            }
            $profile = $seller->sellerProfile;
            $seller->setAttribute('shop_name', filled($profile?->shop_name) ? $profile->shop_name : $profile?->business_name);
            $seller->setAttribute('shop_description', $profile?->shop_description);
            $seller->setAttribute('away_until', $profile?->away_until?->isFuture() ? $profile->away_until->setTimezone('Asia/Manila')->toIso8601String() : null);
            $seller->setAttribute('shop_image_url', $profile?->shopImageUrl($seller));
            $seller->setAttribute('is_verified', $profile?->verification_status === 'VERIFIED' && (bool) $profile->is_verified);
            $listing->setAttribute('public_pickup_location', $profile?->publicPickupLocation());
            $seller->unsetRelation('sellerProfile');
        }
    }

    public function mine(Request $request): JsonResponse
    {
        abort_unless($request->user()?->role === Role::SELLER, 403);
        $sellerId = (int) $request->user()->id;

        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:120'],
            'category_id' => ['nullable', 'integer', Rule::exists('categories', 'id')],
            'status' => ['nullable', Rule::in(array_map(static fn (ListingStatus $status): string => $status->value, ListingStatus::cases()))],
            'sort' => ['nullable', Rule::in(['name', 'category', 'price', 'quantity', 'status', 'created_at', 'updated_at'])],
            'direction' => ['nullable', Rule::in(['asc', 'desc'])],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $statusCounts = $request->user()->livestockListings()
            ->selectRaw('status, COUNT(*) AS listing_count')
            ->groupBy('status')
            ->pluck('listing_count', 'status');
        $summary = [
            'total' => (int) $statusCounts->sum(),
            'active' => (int) $statusCounts->get(ListingStatus::ACTIVE->value, 0),
            'pending_review' => (int) $statusCounts->get(ListingStatus::PENDING_REVIEW->value, 0),
            'draft' => (int) $statusCounts->get(ListingStatus::DRAFT->value, 0),
        ];
        $query = $request->user()->livestockListings()->with(['category', 'images']);
        $term = trim((string) ($filters['q'] ?? ''));
        if ($term !== '') {
            $query->where(function ($listingQuery) use ($term): void {
                $listingQuery->where('name', 'like', "%{$term}%")
                    ->orWhereHas('category', fn ($categoryQuery) => $categoryQuery->where('name', 'like', "%{$term}%"));
                if (ctype_digit($term)) {
                    $listingQuery->orWhere('livestock_listings.id', (int) $term);
                }
            });
        }
        if (isset($filters['category_id'])) {
            $query->where('category_id', $filters['category_id']);
        }
        if (isset($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        $sort = $filters['sort'] ?? 'created_at';
        $direction = $filters['direction'] ?? 'desc';
        match ($sort) {
            'name' => $query->orderBy('name', $direction),
            'category' => $query->orderBy(Category::query()->select('name')->whereColumn('categories.id', 'livestock_listings.category_id'), $direction),
            'price' => $query->orderByRaw('COALESCE(price_per_head, price_per_kilo) '.strtoupper($direction)),
            'quantity' => $query->orderBy('quantity', $direction),
            'status' => $query->orderBy('status', $direction),
            'created_at' => $query->orderBy('created_at', $direction),
            'updated_at' => $query->orderBy('updated_at', $direction),
            default => $query->orderByDesc('created_at'),
        };
        $query->orderByDesc('id');

        $listings = $query->paginate(15)->appends($request->query());
        $listings->getCollection()->each(function (LivestockListing $listing) use ($sellerId): void {
            $listing->setAttribute('inventory_key', SellerInventoryListingKey::make($sellerId, (int) $listing->id));
        });

        return response()->json([
            'listings' => $listings,
            'summary' => $summary,
        ]);
    }

    public function store(Request $request, SystemSettingsService $settings): JsonResponse
    {
        abort_unless($request->user()?->role === Role::SELLER, 403);
        if ($settings->getBoolean('seller_verification_required')) {
            $profile = $request->user()->sellerProfile()->first();
            abort_unless(
                $request->user()->hasVerifiedContactMethod() || $profile?->is_verified,
                403,
                'Verify your email address or mobile number, or complete seller identity review, before creating livestock listings.',
            );
        }
        $data = $this->validated($request, $settings);
        $images = $data['images'] ?? [];
        $imageFiles = $data['image_files'] ?? [];
        unset($data['images'], $data['image_files']);
        $storedPaths = [];

        try {
            $listing = DB::transaction(function () use ($request, $data, $images, $imageFiles, &$storedPaths): LivestockListing {
                $listing = $request->user()->livestockListings()->create($data + ['status' => ListingStatus::DRAFT]);
                $this->saveListingImages($listing, $images, $imageFiles, $storedPaths);

                return $listing->load(['category', 'images']);
            });
        } catch (\Throwable $exception) {
            $this->cleanupListingImagePaths($storedPaths);
            throw $exception;
        }

        return response()->json(['listing' => $listing], 201);
    }

    public function update(Request $request, LivestockListing $listing, SystemSettingsService $settings): JsonResponse
    {
        abort_unless($request->user()?->role === Role::SELLER && $listing->seller_id === $request->user()->id, 403);
        abort_unless(in_array($listing->status, [ListingStatus::DRAFT, ListingStatus::REJECTED], true), 409);

        $data = $this->validated($request, $settings);
        $imagesProvided = array_key_exists('images', $data) || array_key_exists('image_files', $data);
        $images = $data['images'] ?? [];
        $imageFiles = $data['image_files'] ?? [];
        unset($data['images'], $data['image_files']);
        $storedPaths = [];
        try {
            DB::transaction(function () use ($request, $listing, $data, $imagesProvided, $images, $imageFiles, &$storedPaths): void {
                $locked = LivestockListing::query()->lockForUpdate()->findOrFail($listing->id);
                abort_unless($locked->seller_id === $request->user()->id, 403);
                abort_unless(in_array($locked->status, [ListingStatus::DRAFT, ListingStatus::REJECTED], true), 409);
                $locked->update($data);
                if ($imagesProvided) {
                    $locked->images()->delete();
                    $this->saveListingImages($locked, $images, $imageFiles, $storedPaths);
                }
            });
        } catch (\Throwable $exception) {
            $this->cleanupListingImagePaths($storedPaths);
            throw $exception;
        }

        return response()->json(['listing' => $listing->refresh()->load(['category', 'images'])]);
    }

    public function destroy(Request $request, LivestockListing $listing): JsonResponse
    {
        abort_unless($request->user()?->role === Role::SELLER && $listing->seller_id === $request->user()->id, 403);

        DB::transaction(function () use ($request, $listing): void {
            $locked = LivestockListing::query()->lockForUpdate()->findOrFail($listing->id);
            abort_unless($locked->seller_id === $request->user()->id, 403);
            abort_unless(in_array($locked->status, [ListingStatus::DRAFT, ListingStatus::REJECTED], true), 409);
            $locked->delete();
        });

        return response()->json(['message' => 'Listing deleted.']);
    }

    public function cancel(Request $request, LivestockListing $listing): JsonResponse
    {
        abort_unless($request->user()?->role === Role::SELLER && $listing->seller_id === $request->user()->id, 403);

        DB::transaction(function () use ($request, $listing): void {
            $locked = LivestockListing::query()->lockForUpdate()->findOrFail($listing->id);
            abort_unless($locked->seller_id === $request->user()->id, 403);
            abort_unless(in_array($locked->status, [ListingStatus::ACTIVE, ListingStatus::PENDING_REVIEW], true), 409, 'Only active or pending listings can be cancelled.');
            $locked->update(['status' => ListingStatus::DRAFT]);
        });

        return response()->json([
            'message' => 'Listing cancelled and returned to drafts.',
            'listing' => $listing->refresh()->load(['category', 'images']),
        ]);
    }

    public function submit(Request $request, LivestockListing $listing, SystemSettingsService $settings, SellerPickupLocationService $pickupLocations): JsonResponse
    {
        abort_unless($request->user()?->role === Role::SELLER && $listing->seller_id === $request->user()->id, 403);
        abort_unless(in_array($listing->status, [ListingStatus::DRAFT, ListingStatus::REJECTED], true), 409);

        if ($settings->getBoolean('seller_listing_approval_required')) {
            DB::transaction(function () use ($listing, $settings, $pickupLocations): void {
                $locked = LivestockListing::query()->lockForUpdate()->findOrFail($listing->id);
                abort_unless(in_array($locked->status, [ListingStatus::DRAFT, ListingStatus::REJECTED], true), 409);
                $pickupLocations->assertValidLocation($locked->seller_id, true);
                $this->assertActiveListingLimit($locked->seller_id, $settings, $locked->id);
                $locked->update(['status' => ListingStatus::PENDING_REVIEW]);
            });
            ModerateListing::dispatch($listing->id)->onConnection('database')->afterCommit();
            $listing->refresh();

            return response()->json(['listing' => $listing]);
        }

        DB::transaction(function () use ($request, $listing, $settings, $pickupLocations): void {
            $locked = LivestockListing::query()->lockForUpdate()->findOrFail($listing->id);
            abort_unless($locked->seller_id === $request->user()->id, 403);
            abort_unless(in_array($locked->status, [ListingStatus::DRAFT, ListingStatus::REJECTED], true), 409);
            User::query()->lockForUpdate()->findOrFail($locked->seller_id);
            $pickupLocations->assertValidLocation($locked->seller_id, true);
            $this->assertActiveListingLimit($locked->seller_id, $settings, $locked->id);
            $locked->update(['status' => ListingStatus::ACTIVE]);
        });
        $listing->refresh();

        return response()->json(['listing' => $listing]);
    }

    public function review(Request $request, LivestockListing $listing, SystemSettingsService $settings, SellerPickupLocationService $pickupLocations): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        $data = $request->validate(['status' => ['required', Rule::in([ListingStatus::ACTIVE->value, ListingStatus::REJECTED->value, ListingStatus::DISABLED->value])]]);
        DB::transaction(function () use ($listing, $data, $settings, $pickupLocations): void {
            $locked = LivestockListing::query()->lockForUpdate()->findOrFail($listing->id);
            abort_unless($locked->status === ListingStatus::PENDING_REVIEW, 409);
            if ($data['status'] === ListingStatus::ACTIVE->value) {
                User::query()->lockForUpdate()->findOrFail($locked->seller_id);
                $pickupLocations->assertValidLocation($locked->seller_id, true);
                $this->assertActiveListingLimit($locked->seller_id, $settings, $locked->id);
            }
            $locked->update(['status' => $data['status']]);
        });

        return response()->json(['listing' => $listing->fresh()]);
    }

    private function assertActiveListingLimit(int $sellerId, SystemSettingsService $settings, ?int $excludeListingId = null): void
    {
        $limit = max(0, $settings->getInt('maximum_active_listings'));
        $activeCount = LivestockListing::query()
            ->where('seller_id', $sellerId)
            ->where('status', ListingStatus::ACTIVE)
            ->when($excludeListingId !== null, fn ($query) => $query->whereKeyNot($excludeListingId))
            ->count();

        if ($activeCount >= $limit) {
            abort(422, 'Maximum active listings reached.');
        }
    }

    private function validated(Request $request, SystemSettingsService $settings): array
    {
        $data = $request->validate([
            'category_id' => ['required', 'integer', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:180'],
            'breed' => ['nullable', 'string', 'max:120'],
            'sex' => ['nullable', 'string', 'max:20'],
            'age_months' => ['nullable', 'integer', 'min:0', 'max:600'],
            'estimated_weight_kg' => ['nullable', 'numeric', 'gt:0'],
            'quantity' => ['required', 'integer', 'min:'.$settings->getInt('minimum_livestock_quantity'), 'max:'.$settings->getInt('maximum_livestock_quantity')],
            'description' => ['nullable', 'string', 'max:5000'],
            'pickup_location' => ['nullable', 'string', 'max:500'],
            'health_information' => ['nullable', 'string', 'max:3000'],
            'vaccination_information' => ['nullable', 'string', 'max:3000'],
            'pricing_type' => ['required', Rule::enum(PricingType::class)],
            'price_per_kilo' => ['nullable', 'numeric', 'gt:0', 'required_if:pricing_type,'.PricingType::PER_KILO->value],
            'price_per_head' => ['nullable', 'numeric', 'gt:0', 'required_if:pricing_type,'.PricingType::PER_HEAD->value],
            'images' => ['nullable', 'array', 'max:5'],
            'images.*' => ['url:http,https', 'max:2048'],
            'image_files' => ['nullable', 'array', 'max:5'],
            'image_files.*' => ['file', 'image', 'mimes:jpg,jpeg,png,webp', 'max:10240', new ValidFarmgateImage],
        ]);

        if ($request->user()?->requires_verification_for_publication && filled($data['images'] ?? [])) {
            throw ValidationException::withMessages([
                'images' => 'Upload listing photos directly to keep your private shop images protected.',
            ]);
        }

        if (count($data['images'] ?? []) + count($data['image_files'] ?? []) > 5) {
            throw ValidationException::withMessages([
                'image_files' => 'A listing can have at most five photos.',
            ]);
        }

        return $data;
    }

    /**
     * @param  array<int, string>  $urls
     * @param  array<int, UploadedFile>  $files
     * @param  array<int, array{disk: string, path: string}>  $storedPaths
     */
    private function saveListingImages(LivestockListing $listing, array $urls, array $files, array &$storedPaths): void
    {
        foreach ($urls as $index => $url) {
            $listing->images()->create(['url' => $url, 'sort_order' => $index]);
        }

        foreach ($files as $index => $file) {
            $seller = $listing->seller()->firstOrFail();
            $disk = $seller->requires_verification_for_publication ? 'seller_private' : 'public';
            $path = app(ImageUploadService::class)->storeOptimized($file, 'listing-images', $disk);
            $storedPaths[] = ['disk' => $disk, 'path' => $path];
            $image = $listing->images()->create([
                'url' => $disk === 'public' ? Storage::disk('public')->url($path) : $path,
                'sort_order' => count($urls) + $index,
            ]);
            if ($disk === 'seller_private') {
                $image->forceFill(['storage_disk' => $disk])->save();
            }
        }
    }

    /**
     * @param  array<int, array{disk: string, path: string}>  $storedPaths
     */
    private function cleanupListingImagePaths(array $storedPaths): void
    {
        foreach ($storedPaths as $storedPath) {
            Storage::disk($storedPath['disk'])->delete($storedPath['path']);
        }
    }
}
