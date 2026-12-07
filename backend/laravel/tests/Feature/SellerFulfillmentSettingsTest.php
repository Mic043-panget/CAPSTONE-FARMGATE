<?php

namespace Tests\Feature;

use App\Enums\ListingStatus;
use App\Enums\OrderStatus;
use App\Enums\PricingType;
use App\Enums\Role;
use App\Models\Category;
use App\Models\LivestockListing;
use App\Models\Order;
use App\Models\User;
use App\Services\OrientalMindoroAddressService;
use App\Services\SellerDeliveryPricingService;
use App\Services\SystemSettingsService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

class SellerFulfillmentSettingsTest extends TestCase
{
    use RefreshDatabase;

    public function test_qr_payment_must_be_uploaded_before_seller_can_enable_it(): void
    {
        Storage::fake('seller_private');
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $profile = $seller->sellerProfile()->create();

        $this->actingAs($seller)->patchJson('/api/seller/fulfillment-settings', [
            'seller_payment_methods' => ['COD', 'GCASH'],
        ])->assertUnprocessable();
        $this->assertSame(['COD'], $profile->fresh()->seller_payment_methods ?? ['COD']);

        $upload = $this->actingAs($seller)->post('/api/seller/payment-qr/GCASH', [
            'qr' => UploadedFile::fake()->image('seller-gcash.png'),
        ])->assertOk()
            ->assertJsonPath('message', 'GCash is now available to buyers at checkout.')
            ->assertJsonPath('settings.seller_payment_methods', ['COD', 'GCASH']);
        $qrPath = $profile->fresh()->gcash_qr_path;
        $this->assertNotNull($qrPath);
        Storage::disk('seller_private')->assertExists($qrPath);

        $qrUrl = $upload->json('settings.payment_qr_codes.GCASH');
        $this->actingAs(User::factory()->create(['role' => Role::BUYER]))->get($qrUrl)->assertForbidden();
        $this->actingAs($seller)->get($qrUrl)->assertOk()->assertHeader('Cache-Control', 'no-store, private');

        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $category = Category::create(['name' => 'GCash checkout livestock', 'slug' => 'gcash-checkout-livestock']);
        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'GCash checkout goat',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 100,
            'status' => ListingStatus::ACTIVE,
        ]);
        $this->actingAs($buyer)->postJson('/api/checkout/quote', [
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
        ])->assertOk()->assertJsonPath('available_payment_methods', ['COD', 'GCASH']);

        $order = Order::create([
            'buyer_id' => $buyer->id,
            'seller_id' => $seller->id,
            'status' => OrderStatus::PENDING_CONFIRMATION,
            'payment_method' => 'GCASH',
            'payment_status' => 'PENDING',
            'payment_qr_path_snapshot' => $qrPath,
            'payment_qr_mime_type_snapshot' => 'image/webp',
            'total_amount' => 100,
        ]);
        $this->actingAs($seller)->post('/api/seller/payment-qr/GCASH', [
            'qr' => UploadedFile::fake()->image('replacement-gcash.png'),
        ])->assertOk();
        Storage::disk('seller_private')->assertExists($qrPath);
        $this->actingAs($buyer)->get("/api/orders/{$order->id}/payment-qr")->assertOk();

        $this->actingAs($seller)->patchJson('/api/seller/fulfillment-settings', [
            'seller_payment_methods' => ['COD'],
        ])->assertOk()
            ->assertJsonPath('settings.seller_payment_methods', ['COD']);
    }

    public function test_existing_gcash_qr_uploads_are_enabled_without_removing_other_payment_choices(): void
    {
        $sellerWithQr = User::factory()->create(['role' => Role::SELLER]);
        $profileWithQr = $sellerWithQr->sellerProfile()->create([
            'gcash_qr_path' => 'seller-payment-qrs/'.$sellerWithQr->id.'/gcash.webp',
            'seller_payment_methods' => ['COD', 'QRPH'],
        ]);
        $sellerWithNullSettings = User::factory()->create(['role' => Role::SELLER]);
        $profileWithNullSettings = $sellerWithNullSettings->sellerProfile()->create([
            'gcash_qr_path' => 'seller-payment-qrs/'.$sellerWithNullSettings->id.'/gcash.webp',
            'seller_payment_methods' => null,
        ]);
        $sellerWithoutQr = User::factory()->create(['role' => Role::SELLER]);
        $profileWithoutQr = $sellerWithoutQr->sellerProfile()->create([
            'seller_payment_methods' => ['COD'],
        ]);

        $migration = require database_path('migrations/2026_12_07_000001_enable_gcash_for_sellers_with_uploaded_qr.php');
        $migration->up();

        $this->assertSame(['COD', 'QRPH', 'GCASH'], $profileWithQr->fresh()->seller_payment_methods);
        $this->assertSame(['COD', 'GCASH'], $profileWithNullSettings->fresh()->seller_payment_methods);
        $this->assertSame(['COD'], $profileWithoutQr->fresh()->seller_payment_methods);
    }

    public function test_fulfillment_settings_are_seller_owned_and_validate_enabled_services(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $profile = $seller->sellerProfile()->create([
            'pickup_location_confirmed' => true,
            'latitude' => 12.5,
            'longitude' => 121.1,
        ]);
        $this->actingAs($seller)->getJson('/api/seller/fulfillment-settings')
            ->assertOk()
            ->assertJsonPath('settings.fulfillment_mode', 'BOTH')
            ->assertJsonPath('settings.seller_delivery_enabled', false)
            ->assertJsonPath('settings.seller_payment_methods.0', 'COD');

        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $this->actingAs($buyer)->patchJson('/api/seller/fulfillment-settings', [
            'fulfillment_mode' => 'PICKUP_ONLY',
        ])->assertForbidden();

        $this->actingAs($seller)->patchJson('/api/seller/fulfillment-settings', [
            'fulfillment_mode' => 'DELIVERY_ONLY',
            'seller_delivery_enabled' => true,
            'seller_payment_methods' => ['COD'],
        ])->assertOk()
            ->assertJsonPath('settings.fulfillment_mode', 'DELIVERY_ONLY')
            ->assertJsonPath('settings.seller_delivery_enabled', true)
            ->assertJsonPath('settings.seller_payment_methods', ['COD']);

        $profile->forceFill(['pickup_location_confirmed' => false])->save();
        $this->actingAs($seller)->patchJson('/api/seller/fulfillment-settings', [
            'seller_delivery_enabled' => true,
        ])->assertUnprocessable();
    }

    public function test_delivery_areas_use_validated_address_codes_and_reject_duplicates(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $addresses = app(OrientalMindoroAddressService::class);
        $municipality = $addresses->municipalities()[0];
        $barangay = $addresses->barangays($municipality['code'])[0];
        $areas = [
            [
                'area_type' => 'MUNICIPALITY',
                'municipality_code' => $municipality['code'],
                'fee' => 100,
            ],
            [
                'area_type' => 'BARANGAY',
                'municipality_code' => $municipality['code'],
                'barangay_code' => $barangay['code'],
                'fee' => 40,
            ],
        ];

        $this->actingAs($seller)->putJson('/api/seller/delivery-areas', ['areas' => $areas])
            ->assertOk()
            ->assertJsonCount(2, 'settings.delivery_areas')
            ->assertJsonFragment(['area_name' => $barangay['name']]);

        $this->actingAs($seller)->putJson('/api/seller/delivery-areas', [
            'areas' => [$areas[0], $areas[0]],
        ])->assertUnprocessable();
        $this->actingAs($seller)->putJson('/api/seller/delivery-areas', [
            'areas' => [[
                'area_type' => 'BARANGAY',
                'municipality_code' => $municipality['code'],
                'barangay_code' => '0000000000',
                'fee' => 10,
            ]],
        ])->assertUnprocessable();

        $this->actingAs($seller)->patchJson('/api/seller/fulfillment-settings', [
            'seller_delivery_pricing_mode' => 'PER_PLACE',
        ])->assertOk()
            ->assertJsonPath('settings.seller_delivery_pricing_mode', 'PER_PLACE');
    }

    public function test_delivery_area_fees_are_retained_while_switching_pricing_modes(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $profile = $seller->sellerProfile()->create(['seller_delivery_pricing_mode' => 'FREE']);
        $addresses = app(OrientalMindoroAddressService::class);
        $municipality = $addresses->municipalities()[0];

        $this->actingAs($seller)->putJson('/api/seller/delivery-areas', [
            'pricing_mode' => 'PER_PLACE',
            'areas' => [[
                'area_type' => 'MUNICIPALITY',
                'municipality_code' => $municipality['code'],
                'fee' => 75,
            ]],
        ])->assertOk()
            ->assertJsonPath('settings.delivery_areas.0.fee', '75.00');

        $this->actingAs($seller)->patchJson('/api/seller/fulfillment-settings', [
            'seller_delivery_pricing_mode' => 'PER_PLACE',
        ])->assertOk()
            ->assertJsonPath('settings.seller_delivery_pricing_mode', 'PER_PLACE');

        $this->assertSame('75.00', $profile->deliveryAreas()->firstOrFail()->fee);
        $this->actingAs($seller)->putJson('/api/seller/delivery-areas', [
            'pricing_mode' => 'FREE',
            'areas' => [[
                'area_type' => 'MUNICIPALITY',
                'municipality_code' => $municipality['code'],
            ]],
        ])->assertUnprocessable();
        $this->assertSame('75.00', $profile->deliveryAreas()->firstOrFail()->fee);
        $this->actingAs($seller)->putJson('/api/seller/delivery-areas', [
            'pricing_mode' => null,
            'areas' => [],
        ])->assertUnprocessable();
        $this->assertDatabaseCount('seller_delivery_areas', 1);
    }

    public function test_custom_delivery_pricing_uses_barangay_precedence_and_distance_formula(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $profile = $seller->sellerProfile()->create([
            'seller_delivery_pricing_mode' => 'PER_PLACE',
        ]);
        $addresses = app(OrientalMindoroAddressService::class);
        $municipality = $addresses->municipalities()[0];
        $barangay = $addresses->barangays($municipality['code'])[0];
        $profile->deliveryAreas()->createMany([
            [
                'area_type' => 'MUNICIPALITY',
                'area_code' => $municipality['code'],
                'municipality_code' => $municipality['code'],
                'municipality_name' => $municipality['name'],
                'area_name' => $municipality['name'],
                'fee' => 100,
            ],
            [
                'area_type' => 'BARANGAY',
                'area_code' => $barangay['code'],
                'municipality_code' => $municipality['code'],
                'municipality_name' => $municipality['name'],
                'area_name' => $barangay['name'],
                'fee' => 40,
            ],
        ]);
        $pricing = app(SellerDeliveryPricingService::class);
        $location = [
            'province' => 'Oriental Mindoro',
            'city_municipality' => $municipality['name'],
            'barangay' => $barangay['name'],
        ];
        $settings = app(SystemSettingsService::class);

        $this->assertSame(40.0, $pricing->quote($profile, $location, 5, 1000, $settings));
        $this->assertSame(100.0, $pricing->quote($profile, [...$location, 'barangay' => 'Another Barangay'], 5, 1000, $settings));

        $profile->forceFill([
            'seller_delivery_pricing_mode' => 'BY_DISTANCE',
            'seller_delivery_starting_fee' => 50,
            'seller_delivery_included_km' => 3,
            'seller_delivery_fee_per_km' => 10,
            'seller_delivery_max_km' => 15,
        ])->save();
        $this->assertSame(50.0, $pricing->quote($profile, $location, 2, 1000, $settings));
        $this->assertSame(70.0, $pricing->quote($profile, $location, 5, 1000, $settings));
        $this->assertSame(120.0, $pricing->quote($profile, $location, 10, 1000, $settings));
        try {
            $pricing->quote($profile, [...$location, 'province' => 'Quezon'], 5, 1000, $settings);
            $this->fail('A delivery outside Oriental Mindoro should not match a configured area.');
        } catch (ValidationException $exception) {
            $this->assertArrayHasKey('delivery_location', $exception->errors());
        }
    }

    public function test_checkout_quote_respects_fulfillment_and_seller_payment_settings(): void
    {
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create([
            'fulfillment_mode' => 'DELIVERY_ONLY',
            'seller_payment_methods' => ['COD'],
        ]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Boer Goat',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 6000,
            'status' => ListingStatus::ACTIVE,
        ]);

        $this->actingAs($buyer)->postJson('/api/checkout/quote', [
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
        ])->assertOk()
            ->assertJsonPath('delivery_method_available', false)
            ->assertJsonPath('available_delivery_methods.0', 'STANDARD_DELIVERY');

        $seller->sellerProfile()->update(['fulfillment_mode' => 'BOTH']);
        $this->actingAs($buyer)->postJson('/api/checkout/quote', [
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
        ])->assertOk()
            ->assertJsonPath('available_payment_methods', ['COD']);

        $this->actingAs($buyer)->postJson('/api/checkout', [
            'idempotency_key' => 'checkout-payment-disabled-0001',
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
            'payment_method' => 'GCASH',
        ])->assertUnprocessable();
        $this->assertDatabaseCount('orders', 0);
        $this->assertSame(2, $listing->fresh()->quantity);
    }

    public function test_checkout_uses_server_calculated_seller_delivery_fee(): void
    {
        Http::fake([
            'https://router.project-osrm.org/*' => Http::response([
                'code' => 'Ok',
                'routes' => [['distance' => 5000, 'duration' => 600]],
            ]),
        ]);
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $addresses = app(OrientalMindoroAddressService::class);
        $municipality = $addresses->municipalities()[0];
        $barangay = $addresses->barangays($municipality['code'])[0];
        $profile = $seller->sellerProfile()->create([
            'latitude' => 12.5,
            'longitude' => 121.1,
            'pickup_location_confirmed' => true,
            'seller_delivery_enabled' => true,
            'seller_delivery_pricing_mode' => 'PER_PLACE',
        ]);
        $profile->deliveryAreas()->create([
            'area_type' => 'MUNICIPALITY',
            'area_code' => $municipality['code'],
            'municipality_code' => $municipality['code'],
            'municipality_name' => $municipality['name'],
            'area_name' => $municipality['name'],
            'fee' => 125,
        ]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Boer Goat',
            'quantity' => 2,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 6000,
            'status' => ListingStatus::ACTIVE,
        ]);
        $location = [
            'province' => 'Oriental Mindoro',
            'city_municipality' => $municipality['name'],
            'barangay' => $barangay['name'],
            'postal_code' => '5200',
            'street_address' => 'Farm Road',
            'latitude' => 12.51,
            'longitude' => 121.11,
        ];

        $quote = $this->actingAs($buyer)->postJson('/api/checkout/quote', [
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELLER_DELIVERY',
            'latitude' => $location['latitude'],
            'longitude' => $location['longitude'],
            'shipping_address' => $location,
        ])->assertOk()->assertJsonPath('shipping', '125.00');
        $token = $quote->json('delivery_quote_token');

        $order = $this->actingAs($buyer)->postJson('/api/checkout', [
            'idempotency_key' => 'checkout-seller-area-fee-0001',
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELLER_DELIVERY',
            'payment_method' => 'COD',
            'shipping_address' => [
                ...$location,
                'recipient_name' => 'Buyer',
                'phone_number' => '09123456789',
            ],
            'delivery_quote_token' => $token,
        ])->assertOk()->assertJsonPath('order.delivery_fee', '125.00');

        $this->assertDatabaseHas('orders', [
            'id' => $order->json('order.id'),
            'delivery_fee' => '125.00',
            'delivery_method' => 'SELLER_DELIVERY',
        ]);
    }
}
