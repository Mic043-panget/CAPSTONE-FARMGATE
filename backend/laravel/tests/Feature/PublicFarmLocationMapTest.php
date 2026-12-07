<?php

namespace Tests\Feature;

use App\Enums\ListingStatus;
use App\Enums\PricingType;
use App\Enums\Role;
use App\Models\Category;
use App\Models\LivestockListing;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PublicFarmLocationMapTest extends TestCase
{
    use RefreshDatabase;

    public function test_map_returns_only_public_confirmed_farm_locations_and_available_listing_data(): void
    {
        $category = Category::create(['name' => 'Goats', 'slug' => 'map-goats']);
        $legacy = User::factory()->create([
            'role' => Role::SELLER,
            'name' => 'Public owner',
            'requires_verification_for_publication' => false,
        ]);
        $legacy->sellerProfile()->create([
            'business_name' => 'Public farm',
            'shop_name' => 'Green Farm',
            'address' => 'Private residential street',
            'latitude' => 12.6,
            'longitude' => 121.1,
            'pickup_location_confirmed' => true,
            'pickup_barangay' => 'San Isidro',
            'pickup_city_municipality' => 'Bongabong',
            'pickup_province' => 'Oriental Mindoro',
        ]);
        $this->listing($legacy, $category, ListingStatus::ACTIVE, 3);
        $this->listing($legacy, $category, ListingStatus::ACTIVE, 0);
        $this->listing($legacy, $category, ListingStatus::DISABLED, 4);

        $away = User::factory()->create([
            'role' => Role::SELLER,
            'requires_verification_for_publication' => false,
        ]);
        $away->sellerProfile()->create([
            'shop_name' => 'Away farm',
            'latitude' => 12.7,
            'longitude' => 121.2,
            'pickup_location_confirmed' => true,
            'pickup_city_municipality' => 'Bansud',
            'pickup_province' => 'Oriental Mindoro',
            'away_until' => now()->addDay(),
        ]);

        $unverified = User::factory()->create([
            'role' => Role::SELLER,
            'requires_verification_for_publication' => true,
        ]);
        $unverified->sellerProfile()->create([
            'shop_name' => 'Private new farm',
            'latitude' => 12.8,
            'longitude' => 121.3,
            'pickup_location_confirmed' => true,
            'pickup_city_municipality' => 'Gloria',
            'pickup_province' => 'Oriental Mindoro',
            'verification_status' => 'PENDING',
        ]);

        $paused = User::factory()->create([
            'role' => Role::SELLER,
            'requires_verification_for_publication' => false,
        ]);
        $paused->sellerProfile()->create([
            'shop_name' => 'Paused farm',
            'latitude' => 12.9,
            'longitude' => 121.4,
            'pickup_location_confirmed' => true,
            'pickup_city_municipality' => 'Pinamalayan',
            'pickup_province' => 'Oriental Mindoro',
            'selling_paused_at' => now(),
        ]);

        $unconfirmed = User::factory()->create([
            'role' => Role::SELLER,
            'requires_verification_for_publication' => false,
        ]);
        $unconfirmed->sellerProfile()->create([
            'shop_name' => 'Unconfirmed address farm',
            'address' => 'Private address must not be exposed',
            'latitude' => 13.0,
            'longitude' => 121.5,
            'pickup_city_municipality' => 'Roxas',
            'pickup_province' => 'Oriental Mindoro',
        ]);

        $response = $this->getJson('/api/sellers/locations')
            ->assertOk()
            ->assertJsonCount(2, 'farms')
            ->assertJsonPath('farms.0.id', $legacy->id)
            ->assertJsonPath('farms.0.name', 'Green Farm')
            ->assertJsonPath('farms.0.location_type', 'CONFIRMED_PICKUP')
            ->assertJsonPath('farms.0.location.city_municipality', 'Bongabong')
            ->assertJsonPath('farms.0.available_listings_count', 1)
            ->assertJsonPath('farms.0.categories.0.name', 'Goats')
            ->assertJsonPath('farms.1.id', $away->id)
            ->assertJsonPath('farms.1.availability', 'AWAY');

        $farms = collect($response->json('farms'));
        $this->assertFalse($farms->contains('id', $unverified->id));
        $this->assertFalse($farms->contains('id', $paused->id));
        $this->assertFalse($farms->contains('id', $unconfirmed->id));
        $this->assertArrayNotHasKey('address', $response->json('farms.0'));
        $this->assertArrayNotHasKey('phone', $response->json('farms.0'));
        $this->assertArrayNotHasKey('email', $response->json('farms.0'));
    }

    private function listing(User $seller, Category $category, ListingStatus $status, int $quantity): LivestockListing
    {
        return LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Map test livestock',
            'quantity' => $quantity,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 100,
            'status' => $status,
        ]);
    }
}
