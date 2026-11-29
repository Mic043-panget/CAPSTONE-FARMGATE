<?php

namespace Tests\Feature;

use App\Enums\ListingStatus;
use App\Enums\OrderStatus;
use App\Enums\PricingType;
use App\Enums\Role;
use App\Models\Category;
use App\Models\Interest;
use App\Models\LivestockListing;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Review;
use App\Models\SellerPromotion;
use App\Models\User;
use App\Services\SellerPickupLocationService;
use App\Services\SystemSettingsService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ListingTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_can_create_category_and_buyer_cannot(): void
    {
        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $this->actingAs($admin)->postJson('/api/categories', ['name' => 'Poultry'])
            ->assertCreated()
            ->assertJsonPath('category.name', 'Poultry')
            ->assertJsonPath('category.slug', 'poultry');
        $this->assertDatabaseHas('categories', ['name' => 'Poultry', 'slug' => 'poultry', 'is_active' => true]);

        $this->actingAs(User::factory()->create(['role' => Role::BUYER]))
            ->postJson('/api/categories', ['name' => 'Fish'])
            ->assertForbidden();
    }

    public function test_seller_with_verified_email_can_create_and_submit_a_per_kilo_listing(): void
    {
        $seller = User::factory()->create([
            'role' => Role::SELLER,
            'email_verified_at' => now(),
            'phone_verified_at' => null,
        ]);
        $seller->sellerProfile()->create([
            'latitude' => 12.6,
            'longitude' => 121.1,
            'pickup_location_confirmed' => true,
        ]);
        $category = Category::create(['name' => 'Swine', 'slug' => 'swine']);

        $this->actingAs($seller)->postJson('/api/seller/listings', [
            'category_id' => $category->id,
            'name' => 'Bongabong Native Pig',
            'quantity' => 1,
            'estimated_weight_kg' => 42.5,
            'pricing_type' => PricingType::PER_KILO->value,
            'price_per_kilo' => 220,
            'images' => ['https://example.com/pig.jpg'],
        ])->assertCreated()->assertJsonPath('listing.status', ListingStatus::DRAFT->value);

        $listing = LivestockListing::firstOrFail();
        $this->actingAs($seller)->postJson("/api/seller/listings/{$listing->id}/submit")
            ->assertOk()->assertJsonPath('listing.status', ListingStatus::PENDING_REVIEW->value);
    }

    public function test_buyer_cannot_create_a_listing(): void
    {
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);

        $this->actingAs($buyer)->postJson('/api/seller/listings', [
            'category_id' => $category->id,
            'name' => 'Restricted listing',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD->value,
            'price_per_head' => 1000,
        ])->assertForbidden();
    }

    public function test_seller_cannot_submit_or_admin_activate_a_listing_without_a_saved_pickup_location(): void
    {
        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Pickup-required goat',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1000,
            'status' => ListingStatus::DRAFT,
        ]);

        app(SystemSettingsService::class)->update(['seller_listing_approval_required' => false], $admin->id, 'Pickup requirement test');
        $this->actingAs($seller)->postJson("/api/seller/listings/{$listing->id}/submit")
            ->assertStatus(422)
            ->assertJsonPath('message', SellerPickupLocationService::REQUIRED_MESSAGE);
        $this->assertSame(ListingStatus::DRAFT, $listing->fresh()->status);

        app(SystemSettingsService::class)->update(['seller_listing_approval_required' => true], $admin->id, 'Pickup requirement test');
        $this->actingAs($seller)->postJson("/api/seller/listings/{$listing->id}/submit")
            ->assertStatus(422)
            ->assertJsonPath('message', SellerPickupLocationService::REQUIRED_MESSAGE);
        $this->assertSame(ListingStatus::DRAFT, $listing->fresh()->status);

        $listing->update(['status' => ListingStatus::PENDING_REVIEW]);
        $this->actingAs($admin)->postJson("/api/admin/listings/{$listing->id}/review", ['status' => ListingStatus::ACTIVE->value])
            ->assertStatus(422)
            ->assertJsonPath('message', SellerPickupLocationService::REQUIRED_MESSAGE);
        $this->assertSame(ListingStatus::PENDING_REVIEW, $listing->fresh()->status);

        $this->actingAs($seller)->putJson('/api/seller/profile/location', [
            'latitude' => 12.6,
            'longitude' => 121.1,
        ])->assertOk()->assertJsonPath('profile.pickup_location_confirmed', true);
        $listing->update(['status' => ListingStatus::DRAFT]);
        $this->actingAs($seller)->postJson("/api/seller/listings/{$listing->id}/submit")
            ->assertOk()
            ->assertJsonPath('listing.status', ListingStatus::PENDING_REVIEW->value);
        $this->actingAs($admin)->postJson("/api/admin/listings/{$listing->id}/review", ['status' => ListingStatus::ACTIVE->value])
            ->assertOk()
            ->assertJsonPath('listing.status', ListingStatus::ACTIVE->value);
    }

    public function test_invalid_confirmed_pickup_coordinates_block_seller_submission_and_admin_activation(): void
    {
        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create([
            'latitude' => 91,
            'longitude' => 121.1,
            'pickup_location_confirmed' => true,
        ]);
        $category = Category::create(['name' => 'Cattle', 'slug' => 'invalid-pickup-cattle']);
        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Invalid pickup pin listing',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1000,
            'status' => ListingStatus::DRAFT,
        ]);

        app(SystemSettingsService::class)->update(['seller_listing_approval_required' => false], $admin->id, 'Invalid pickup test');
        $this->actingAs($seller)->postJson("/api/seller/listings/{$listing->id}/submit")
            ->assertStatus(422)
            ->assertJsonPath('message', SellerPickupLocationService::REQUIRED_MESSAGE);
        $this->assertSame(ListingStatus::DRAFT, $listing->fresh()->status);

        $listing->update(['status' => ListingStatus::PENDING_REVIEW]);
        $this->actingAs($admin)->postJson("/api/admin/listings/{$listing->id}/review", ['status' => ListingStatus::ACTIVE->value])
            ->assertStatus(422)
            ->assertJsonPath('message', SellerPickupLocationService::REQUIRED_MESSAGE);
        $this->assertSame(ListingStatus::PENDING_REVIEW, $listing->fresh()->status);
    }

    public function test_seller_must_save_a_real_pickup_pin_before_it_is_confirmed(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $this->actingAs($seller)->putJson('/api/seller/profile/location', [
            'latitude' => 0,
            'longitude' => 0,
        ])->assertStatus(422);

        $this->actingAs($seller)->putJson('/api/seller/profile/location', [
            'latitude' => 12.6,
            'longitude' => 121.1,
        ])->assertOk()
            ->assertJsonPath('profile.pickup_location_confirmed', true);
    }

    public function test_seller_with_verified_mobile_can_create_a_listing_without_verified_email(): void
    {
        $seller = User::factory()->unverified()->create([
            'role' => Role::SELLER,
            'phone_number' => '+639171234567',
            'phone_verified_at' => now(),
        ]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);

        $this->actingAs($seller)->postJson('/api/seller/listings', [
            'category_id' => $category->id,
            'name' => 'Mobile-verified listing',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD->value,
            'price_per_head' => 1000,
        ])->assertCreated()
            ->assertJsonPath('listing.status', ListingStatus::DRAFT->value);
    }

    public function test_unverified_seller_is_blocked_when_verification_is_required(): void
    {
        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $seller = User::factory()->unverified()->create(['role' => Role::SELLER, 'phone_verified_at' => null]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        app(SystemSettingsService::class)->update(['seller_verification_required' => true], $admin->id, 'Seller verification required');

        $this->actingAs($seller)->postJson('/api/seller/listings', [
            'category_id' => $category->id,
            'name' => 'Unverified listing',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD->value,
            'price_per_head' => 1000,
        ])->assertStatus(403)
            ->assertJson(['message' => 'Verify your email address or mobile number, or complete seller identity review, before creating livestock listings.']);
    }

    public function test_public_marketplace_returns_only_active_listings(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Cattle', 'slug' => 'cattle']);
        $base = [
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 50000,
        ];
        $visible = new LivestockListing($base + ['name' => 'Visible', 'status' => ListingStatus::ACTIVE]);
        $visible->seller_id = $seller->id;
        $visible->save();
        $hidden = new LivestockListing($base + ['name' => 'Hidden', 'status' => ListingStatus::PENDING_REVIEW]);
        $hidden->seller_id = $seller->id;
        $hidden->save();

        $this->getJson('/api/listings')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.name', 'Visible');
    }

    public function test_marketplace_returns_distinct_completed_orders_published_listing_reviews_and_safe_pickup_area(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create([
            'address' => 'Private residential street address',
            'latitude' => 12.6,
            'longitude' => 121.1,
            'pickup_location_confirmed' => true,
            'pickup_barangay' => 'San Isidro',
            'pickup_city_municipality' => 'Bongabong',
            'pickup_province' => 'Oriental Mindoro',
        ]);
        $category = Category::create(['name' => 'Cattle', 'slug' => 'marketplace-metrics-cattle']);
        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Marketplace metrics listing',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 50000,
            'status' => ListingStatus::ACTIVE,
        ]);

        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $completedOrder = Order::create([
            'buyer_id' => $buyer->id,
            'seller_id' => $seller->id,
            'status' => OrderStatus::COMPLETED,
            'total_amount' => 100000,
        ]);
        foreach ([1, 2] as $quantity) {
            OrderItem::create([
                'order_id' => $completedOrder->id,
                'listing_id' => $listing->id,
                'quantity' => $quantity,
                'unit_price' => 50000,
                'total_amount' => 50000 * $quantity,
                'pricing_type' => PricingType::PER_HEAD,
            ]);
        }

        $secondBuyer = User::factory()->create(['role' => Role::BUYER]);
        $secondCompletedOrder = Order::create([
            'buyer_id' => $secondBuyer->id,
            'seller_id' => $seller->id,
            'status' => OrderStatus::COMPLETED,
            'total_amount' => 50000,
        ]);
        OrderItem::create([
            'order_id' => $secondCompletedOrder->id,
            'listing_id' => $listing->id,
            'quantity' => 1,
            'unit_price' => 50000,
            'total_amount' => 50000,
            'pricing_type' => PricingType::PER_HEAD,
        ]);

        $cancelledBuyer = User::factory()->create(['role' => Role::BUYER]);
        $cancelledOrder = Order::create([
            'buyer_id' => $cancelledBuyer->id,
            'seller_id' => $seller->id,
            'status' => OrderStatus::CANCELLED,
            'total_amount' => 50000,
        ]);
        OrderItem::create([
            'order_id' => $cancelledOrder->id,
            'listing_id' => $listing->id,
            'quantity' => 1,
            'unit_price' => 50000,
            'total_amount' => 50000,
            'pricing_type' => PricingType::PER_HEAD,
        ]);

        Review::create([
            'order_id' => $completedOrder->id,
            'listing_id' => $listing->id,
            'buyer_id' => $buyer->id,
            'seller_id' => $seller->id,
            'rating' => 5,
            'status' => 'PUBLISHED',
        ]);
        Review::create([
            'order_id' => $secondCompletedOrder->id,
            'listing_id' => $listing->id,
            'buyer_id' => $secondBuyer->id,
            'seller_id' => $seller->id,
            'rating' => 1,
            'status' => 'HIDDEN',
        ]);
        $deletedReview = Review::create([
            'order_id' => $cancelledOrder->id,
            'listing_id' => $listing->id,
            'buyer_id' => $cancelledBuyer->id,
            'seller_id' => $seller->id,
            'rating' => 1,
            'status' => 'PUBLISHED',
        ]);
        $deletedReview->delete();

        $response = $this->getJson('/api/listings')
            ->assertOk()
            ->assertJsonPath('data.0.completed_orders_count', 2)
            ->assertJsonPath('data.0.review_count', 1)
            ->assertJsonPath('data.0.rating_average', 5)
            ->assertJsonPath('data.0.public_pickup_location.barangay', 'San Isidro')
            ->assertJsonPath('data.0.public_pickup_location.city_municipality', 'Bongabong')
            ->assertJsonPath('data.0.public_pickup_location.province', 'Oriental Mindoro');

        $this->assertStringNotContainsString('Private residential street address', $response->getContent());
        $this->assertArrayNotHasKey('latitude', $response->json('data.0.public_pickup_location'));
        $this->assertArrayNotHasKey('longitude', $response->json('data.0.public_pickup_location'));
    }

    public function test_marketplace_filters_real_weight_age_stock_price_and_public_pickup_fields(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Other livestock', 'slug' => 'other-livestock']);
        $matching = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Guinea Fowl',
            'age_months' => 30,
            'estimated_weight_kg' => 3,
            'quantity' => 100,
            'pickup_location' => 'Barangay San Isidro',
            'health_information' => 'Healthy and vaccinated',
            'vaccination_information' => 'Vaccinated this year',
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 950,
            'status' => ListingStatus::ACTIVE,
        ]);
        LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Guinea Fowl without weight',
            'age_months' => 30,
            'quantity' => 100,
            'pickup_location' => 'Barangay San Isidro',
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 950,
            'status' => ListingStatus::ACTIVE,
        ]);
        LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Guinea Fowl per kilo',
            'age_months' => 30,
            'estimated_weight_kg' => 3,
            'quantity' => 100,
            'pickup_location' => 'Barangay San Isidro',
            'pricing_type' => PricingType::PER_KILO,
            'price_per_kilo' => 950,
            'status' => ListingStatus::ACTIVE,
        ]);

        $this->getJson('/api/listings?'.http_build_query([
            'q' => 'Guinea Fowl Barangay San Isidro vaccinated',
            'category_id' => $category->id,
            'min_age_months' => 24,
            'max_age_months' => 36,
            'min_estimated_weight_kg' => 2,
            'max_estimated_weight_kg' => 3,
            'min_quantity' => 100,
            'max_quantity' => 100,
            'quantity_unit' => 'HEAD',
            'quantity_intent' => 'AVAILABLE',
            'min_price' => 900,
            'max_price' => 1000,
            'pricing_type' => PricingType::PER_HEAD->value,
        ]))->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $matching->id);
    }

    public function test_marketplace_price_range_uses_active_promotion_and_keeps_pricing_units_separate(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Chicken', 'slug' => 'chicken']);
        $perHead = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Per head chicken',
            'quantity' => 10,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1000,
            'status' => ListingStatus::ACTIVE,
        ]);
        $perKilo = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Per kilo chicken',
            'quantity' => 10,
            'pricing_type' => PricingType::PER_KILO,
            'price_per_kilo' => 800,
            'status' => ListingStatus::ACTIVE,
        ]);
        SellerPromotion::create([
            'seller_id' => $seller->id,
            'name' => 'Current chicken offer',
            'discount_type' => 'PERCENTAGE',
            'discount_value' => 10,
            'applies_to_all' => true,
            'status' => 'ACTIVE',
            'starts_at' => now()->subHour(),
            'ends_at' => now()->addHour(),
        ]);

        $this->getJson('/api/listings?min_price=890&max_price=910&pricing_type=PER_HEAD')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $perHead->id)
            ->assertJsonPath('data.0.current_price', '900.00');
        $this->getJson('/api/listings?min_price=890&max_price=910&pricing_type=PER_KILO')
            ->assertOk()
            ->assertJsonCount(0, 'data');
        $this->getJson('/api/listings?q=900')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $perHead->id);
        $this->assertNotSame($perHead->id, $perKilo->id);
    }

    public function test_nearby_marketplace_orders_confirmed_seller_locations_without_exposing_coordinates(): void
    {
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $createListing = function (string $name, ?array $location) use ($category): LivestockListing {
            $seller = User::factory()->create(['role' => Role::SELLER]);
            if ($location !== null) {
                $seller->sellerProfile()->create($location);
            }

            return LivestockListing::create([
                'seller_id' => $seller->id,
                'category_id' => $category->id,
                'name' => $name,
                'quantity' => 1,
                'pricing_type' => PricingType::PER_HEAD,
                'price_per_head' => 1000,
                'status' => ListingStatus::ACTIVE,
            ]);
        };
        $nearest = $createListing('Nearby goat', [
            'latitude' => 14.001,
            'longitude' => 121.0,
            'pickup_location_confirmed' => true,
        ]);
        $farther = $createListing('Farther goat', [
            'latitude' => 15.0,
            'longitude' => 121.0,
            'pickup_location_confirmed' => true,
        ]);
        $createListing('Goat without saved pickup location', null);

        $response = $this->postJson('/api/listings/nearby', [
            'near_lat' => 14.0,
            'near_lng' => 121.0,
        ])->assertOk()->assertJsonCount(2, 'data');

        $this->assertSame([$nearest->id, $farther->id], collect($response->json('data'))->pluck('id')->all());
        $this->assertArrayNotHasKey('latitude', $response->json('data.0.seller'));
        $this->assertArrayNotHasKey('sellerProfile', $response->json('data.0.seller'));
        $this->assertStringNotContainsString('near_lat', json_encode($response->json(), JSON_THROW_ON_ERROR));
        $this->assertStringNotContainsString('14.001', json_encode($response->json(), JSON_THROW_ON_ERROR));
        $this->getJson('/api/listings?near_lat=14&near_lng=121')->assertUnprocessable();
        $this->getJson('/api/listings')->assertOk()->assertJsonCount(3, 'data');
    }

    public function test_nearby_marketplace_reports_no_results_when_no_seller_has_a_confirmed_saved_location(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create([
            'latitude' => 14.0,
            'longitude' => 121.0,
            'pickup_location_confirmed' => false,
        ]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Unconfirmed pickup goat',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1000,
            'status' => ListingStatus::ACTIVE,
        ]);

        $this->postJson('/api/listings/nearby', ['near_lat' => 14.0, 'near_lng' => 121.0])
            ->assertOk()
            ->assertJsonCount(0, 'data')
            ->assertJsonPath('total', 0);
    }

    public function test_marketplace_supports_load_more_page_sizes_without_changing_the_default(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Cattle', 'slug' => 'cattle']);
        for ($index = 1; $index <= 21; $index++) {
            $listing = new LivestockListing([
                'category_id' => $category->id,
                'name' => "Farm listing {$index}",
                'quantity' => 1,
                'pricing_type' => PricingType::PER_HEAD,
                'price_per_head' => 50000,
                'status' => ListingStatus::ACTIVE,
            ]);
            $listing->seller_id = $seller->id;
            $listing->save();
        }

        $this->getJson('/api/listings?per_page=20&page=1')
            ->assertOk()
            ->assertJsonCount(20, 'data')
            ->assertJsonPath('per_page', 20)
            ->assertJsonPath('last_page', 2);
        $this->getJson('/api/listings?per_page=20&page=2')
            ->assertOk()
            ->assertJsonCount(1, 'data');
        $this->getJson('/api/listings')
            ->assertOk()
            ->assertJsonCount(15, 'data')
            ->assertJsonPath('per_page', 15);
        $this->getJson('/api/listings?per_page=21')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('per_page');
    }

    public function test_admin_can_approve_a_submitted_listing(): void
    {
        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create([
            'business_name' => 'Verified Seller',
            'is_verified' => true,
            'latitude' => 12.6,
            'longitude' => 121.1,
            'pickup_location_confirmed' => true,
        ]);
        $category = Category::create(['name' => 'Duck', 'slug' => 'duck']);
        $listing = new LivestockListing([
            'category_id' => $category->id,
            'name' => 'Farm Duck',
            'quantity' => 4,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 350,
            'status' => ListingStatus::PENDING_REVIEW,
        ]);
        $listing->seller_id = $seller->id;
        $listing->save();

        $this->actingAs($admin)->postJson("/api/admin/listings/{$listing->id}/review", ['status' => ListingStatus::ACTIVE->value])
            ->assertOk()->assertJsonPath('listing.status', ListingStatus::ACTIVE->value);
    }

    public function test_marketplace_supports_search_filters_and_price_sorting(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create(['business_name' => 'Verified Seller', 'is_verified' => true]);
        $category = Category::create(['name' => 'Swine', 'slug' => 'swine']);
        $otherCategory = Category::create(['name' => 'Cattle', 'slug' => 'cattle']);

        $first = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Bongabong Native Pig',
            'breed' => 'Native',
            'sex' => 'MALE',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_KILO,
            'price_per_kilo' => 300,
            'status' => ListingStatus::ACTIVE,
        ]);

        LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $otherCategory->id,
            'name' => 'Highland Cattle',
            'breed' => 'Angus',
            'sex' => 'FEMALE',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 25000,
            'status' => ListingStatus::ACTIVE,
        ]);

        $this->getJson('/api/listings?q=Pig&category_id='.$category->id.'&pricing_type='.PricingType::PER_KILO->value.'&min_price=100&max_price=500&sort=price_asc')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.name', 'Bongabong Native Pig');

        $this->getJson('/api/listings?sort=newest')
            ->assertOk()
            ->assertJsonPath('data.0.name', 'Highland Cattle');
    }

    public function test_marketplace_search_matches_words_from_listing_details_and_local_livestock_names(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create(['business_name' => 'Kambing at Kalabaw sa Hulo']);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Goat',
            'breed' => 'native goat',
            'sex' => 'FEMALE',
            'age_months' => 10,
            'estimated_weight_kg' => 23,
            'quantity' => 6,
            'description' => 'Small / medium local goats (13–23 kg): roughly 3,250 to 5,750 per head.',
            'pickup_location' => 'Orcunoma, Bongabong Oriental Mindoro',
            'health_information' => 'good and healthy',
            'vaccination_information' => 'vaccinated',
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 5750,
            'status' => ListingStatus::ACTIVE,
        ]);

        foreach ([
            'Small / medium local goats (13–23 kg)',
            'female',
            '23 kg',
            'good and healthy',
            'vaccinated',
            'Orcunoma',
            'kambing',
        ] as $term) {
            $this->getJson('/api/listings?'.http_build_query(['q' => $term]))
                ->assertOk()
                ->assertJsonCount(1, 'data')
                ->assertJsonPath('data.0.id', $listing->id);
        }
    }

    public function test_marketplace_can_sort_active_listings_by_buyer_interest(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $popular = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Popular goat',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1000,
            'status' => ListingStatus::ACTIVE,
        ]);
        LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'New goat',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1000,
            'status' => ListingStatus::ACTIVE,
        ]);

        foreach (range(1, 3) as $index) {
            Interest::create([
                'buyer_id' => User::factory()->create(['role' => Role::BUYER])->id,
                'livestock_listing_id' => $popular->id,
            ]);
        }

        $this->getJson('/api/listings?sort=popular')
            ->assertOk()
            ->assertJsonPath('data.0.name', 'Popular goat')
            ->assertJsonPath('data.0.interests_count', 3);
    }

    public function test_listing_show_returns_related_marketplace_items(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create(['business_name' => 'Verified Seller', 'is_verified' => true]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);

        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Boer Goat',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 5000,
            'status' => ListingStatus::ACTIVE,
        ]);

        LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Alpine Goat',
            'quantity' => 3,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 4500,
            'status' => ListingStatus::ACTIVE,
        ]);

        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $order = Order::create([
            'buyer_id' => $buyer->id,
            'seller_id' => $seller->id,
            'status' => OrderStatus::COMPLETED,
            'total_amount' => 5000,
        ]);
        OrderItem::create([
            'order_id' => $order->id,
            'listing_id' => $listing->id,
            'quantity' => 1,
            'unit_price' => 5000,
            'total_amount' => 5000,
            'pricing_type' => PricingType::PER_HEAD,
        ]);
        Review::create([
            'order_id' => $order->id,
            'buyer_id' => $buyer->id,
            'seller_id' => $seller->id,
            'rating' => 5,
            'comment' => 'Healthy and well cared for.',
            'status' => 'PUBLISHED',
        ]);

        $this->getJson('/api/listings/'.$listing->id)
            ->assertOk()
            ->assertJsonPath('listing.name', 'Boer Goat')
            ->assertJsonPath('listing.completed_orders_count', 1)
            ->assertJsonPath('listing.rating_average', 5)
            ->assertJsonPath('listing.review_count', 1)
            ->assertJsonPath('rating_average', 5)
            ->assertJsonPath('review_count', 1)
            ->assertJsonPath('reviews.0.comment', 'Healthy and well cared for.')
            ->assertJsonCount(1, 'related');
    }

    public function test_listing_expiration_days_hide_old_active_listings(): void
    {
        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create(['business_name' => 'Verified Seller', 'is_verified' => true]);
        $category = Category::create(['name' => 'Pig', 'slug' => 'pig']);

        app(SystemSettingsService::class)->update([
            'listing_expiration_days' => 30,
        ], $admin->id, 'Listing expiration');

        $expired = new LivestockListing([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Expired Pig',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1200,
            'status' => ListingStatus::ACTIVE,
        ]);
        $expired->forceFill(['created_at' => now()->subDays(31), 'updated_at' => now()->subDays(31)])->save();

        $fresh = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Fresh Pig',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1400,
            'status' => ListingStatus::ACTIVE,
        ]);

        $this->getJson('/api/listings')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.name', 'Fresh Pig');
        $this->getJson('/api/listings/'.$expired->id)->assertNotFound();
        $this->getJson('/api/listings/'.$fresh->id)->assertOk();
    }

    public function test_seller_listing_approval_and_max_active_limit_are_enforced(): void
    {
        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create([
            'business_name' => 'Verified Seller',
            'is_verified' => true,
            'latitude' => 12.6,
            'longitude' => 121.1,
            'pickup_location_confirmed' => true,
        ]);
        $category = Category::create(['name' => 'Chicken', 'slug' => 'chicken']);

        app(SystemSettingsService::class)->update([
            'seller_listing_approval_required' => true,
            'maximum_active_listings' => 2,
        ], $admin->id, 'Listing policies');

        LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'First chicken',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 150,
            'status' => ListingStatus::ACTIVE,
        ]);

        $draft = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Second chicken',
            'quantity' => 3,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 175,
            'status' => ListingStatus::DRAFT,
        ]);
        $this->actingAs($seller)->postJson("/api/seller/listings/{$draft->id}/submit")
            ->assertOk()
            ->assertJsonPath('listing.status', ListingStatus::PENDING_REVIEW->value);

        app(SystemSettingsService::class)->update([
            'maximum_active_listings' => 1,
        ], $admin->id, 'Lower listing cap');

        $blocked = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Third chicken',
            'quantity' => 4,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 200,
            'status' => ListingStatus::DRAFT,
        ]);

        $this->actingAs($seller)->postJson("/api/seller/listings/{$blocked->id}/submit")
            ->assertStatus(422)
            ->assertJson(['message' => 'Maximum active listings reached.']);
    }

    public function test_seller_listing_search_and_sort_keep_filters_in_paginated_results(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Swine', 'slug' => 'swine']);
        $otherCategory = Category::create(['name' => 'Cattle', 'slug' => 'cattle']);

        foreach (range(1, 16) as $index) {
            LivestockListing::create([
                'seller_id' => $seller->id,
                'category_id' => $category->id,
                'name' => sprintf('Native pig %02d', $index),
                'quantity' => $index,
                'pricing_type' => PricingType::PER_HEAD,
                'price_per_head' => 1000 + $index,
                'status' => ListingStatus::DRAFT,
            ]);
        }
        LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $otherCategory->id,
            'name' => 'Farm cattle',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 500,
            'status' => ListingStatus::DRAFT,
        ]);
        LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Rejected listing',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 3000,
            'status' => ListingStatus::REJECTED,
        ]);

        $response = $this->actingAs($seller)->getJson('/api/seller/listings?q=Swine&sort=name&direction=asc&page=2')
            ->assertOk()
            ->assertJsonPath('listings.current_page', 2)
            ->assertJsonPath('listings.last_page', 2)
            ->assertJsonPath('listings.data.0.name', 'Native pig 16');
        $this->assertStringContainsString('q=Swine', $response->json('listings.prev_page_url'));
        $this->assertStringContainsString('sort=name', $response->json('listings.prev_page_url'));
        $this->assertStringContainsString('direction=asc', $response->json('listings.prev_page_url'));

        $this->getJson('/api/seller/listings?q=Native&sort=price&direction=asc')
            ->assertOk()
            ->assertJsonPath('listings.data.0.name', 'Native pig 01');
        $this->getJson('/api/seller/listings?sort=category&direction=asc')
            ->assertOk()
            ->assertJsonPath('listings.data.0.name', 'Farm cattle');
        $this->getJson('/api/seller/listings?sort=quantity&direction=desc')
            ->assertOk()
            ->assertJsonPath('listings.data.0.name', 'Native pig 16');
        $this->getJson('/api/seller/listings?sort=status&direction=desc')
            ->assertOk()
            ->assertJsonPath('listings.data.0.name', 'Rejected listing');

        $this->getJson("/api/seller/listings?category_id={$otherCategory->id}&status=DRAFT")
            ->assertOk()
            ->assertJsonPath('listings.total', 1)
            ->assertJsonPath('listings.data.0.name', 'Farm cattle')
            ->assertJsonPath('summary.total', 18)
            ->assertJsonPath('summary.draft', 17)
            ->assertJsonPath('summary.pending_review', 0);
        $this->getJson('/api/seller/listings?status=REJECTED')
            ->assertOk()
            ->assertJsonPath('listings.total', 1)
            ->assertJsonPath('listings.data.0.name', 'Rejected listing');

        $this->getJson('/api/seller/listings?sort=created_at;DROP%20TABLE%20users')
            ->assertUnprocessable();
    }

    public function test_seller_can_edit_and_delete_only_owned_draft_or_rejected_listings(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $otherSeller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $draft = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Old listing name',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1800,
            'status' => ListingStatus::DRAFT,
        ]);
        $active = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Published goat',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 2000,
            'status' => ListingStatus::ACTIVE,
        ]);

        $this->actingAs($seller)->putJson("/api/seller/listings/{$draft->id}", [
            'category_id' => $category->id,
            'name' => 'Updated goat',
            'quantity' => 3,
            'pricing_type' => PricingType::PER_HEAD->value,
            'price_per_head' => 2100,
        ])->assertOk()->assertJsonPath('listing.name', 'Updated goat');

        $this->actingAs($otherSeller)->deleteJson("/api/seller/listings/{$draft->id}")
            ->assertForbidden();
        $this->actingAs($seller)->deleteJson("/api/seller/listings/{$active->id}")
            ->assertStatus(409);
        $this->deleteJson("/api/seller/listings/{$draft->id}")
            ->assertOk()
            ->assertJson(['message' => 'Listing deleted.']);

        $this->assertSoftDeleted('livestock_listings', ['id' => $draft->id]);
        $this->assertDatabaseHas('livestock_listings', ['id' => $active->id, 'status' => ListingStatus::ACTIVE->value]);
    }

    public function test_listing_submit_without_review_and_delete_cannot_cross_status_transition(): void
    {
        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create([
            'latitude' => 12.6,
            'longitude' => 121.1,
            'pickup_location_confirmed' => true,
        ]);
        $category = Category::create(['name' => 'Sheep', 'slug' => 'sheep']);
        app(SystemSettingsService::class)->update([
            'seller_listing_approval_required' => false,
        ], $admin->id, 'Disable listing review');
        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Local sheep',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 4000,
            'status' => ListingStatus::DRAFT,
        ]);

        $this->actingAs($seller)->postJson("/api/seller/listings/{$listing->id}/submit")
            ->assertOk()
            ->assertJsonPath('listing.status', ListingStatus::ACTIVE->value);
        $this->deleteJson("/api/seller/listings/{$listing->id}")
            ->assertStatus(409);
    }

    public function test_seller_can_cancel_active_and_pending_listings_back_to_draft(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $otherSeller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Cattle', 'slug' => 'cattle']);
        $active = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Active cattle',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 50000,
            'status' => ListingStatus::ACTIVE,
        ]);
        $pending = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Pending cattle',
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 50000,
            'status' => ListingStatus::PENDING_REVIEW,
        ]);

        $this->actingAs($otherSeller)->postJson("/api/seller/listings/{$pending->id}/cancel")
            ->assertForbidden();

        $this->actingAs($seller)->postJson("/api/seller/listings/{$pending->id}/cancel")
            ->assertOk()
            ->assertJsonPath('message', 'Listing cancelled and returned to drafts.')
            ->assertJsonPath('listing.status', ListingStatus::DRAFT->value);
        $this->postJson("/api/seller/listings/{$active->id}/cancel")
            ->assertOk()
            ->assertJsonPath('listing.status', ListingStatus::DRAFT->value);

        $this->assertDatabaseHas('livestock_listings', ['id' => $active->id, 'status' => ListingStatus::DRAFT->value]);
        $this->assertDatabaseHas('livestock_listings', ['id' => $pending->id, 'status' => ListingStatus::DRAFT->value]);
    }

    public function test_seller_cannot_cancel_draft_rejected_or_sold_listing(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);

        foreach ([ListingStatus::DRAFT, ListingStatus::REJECTED, ListingStatus::SOLD] as $status) {
            $listing = LivestockListing::create([
                'seller_id' => $seller->id,
                'category_id' => $category->id,
                'name' => "Listing {$status->value}",
                'quantity' => 1,
                'pricing_type' => PricingType::PER_HEAD,
                'price_per_head' => 1000,
                'status' => $status,
            ]);

            $this->actingAs($seller)->postJson("/api/seller/listings/{$listing->id}/cancel")
                ->assertStatus(409);
            $this->assertDatabaseHas('livestock_listings', ['id' => $listing->id, 'status' => $status->value]);
        }
    }
}
