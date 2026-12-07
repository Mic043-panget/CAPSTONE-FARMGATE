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

class SellerShopAvailabilityTest extends TestCase
{
    use RefreshDatabase;

    public function test_away_mode_keeps_the_shop_visible_but_blocks_new_orders(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $listing = $this->listing($seller);
        $returnDate = now('Asia/Manila')->addDays(3)->format('Y-m-d');

        $this->actingAs($seller)->putJson('/api/seller/shop-settings', $this->settingsPayload([
            'away_return_date' => $returnDate,
        ]))->assertOk()
            ->assertJsonPath('settings.is_away', true)
            ->assertJsonPath('settings.away_return_date', $returnDate);

        $shopResponse = $this->getJson("/api/sellers/{$seller->id}/shop")
            ->assertOk()
            ->assertJsonPath('seller.shop_description', 'A family-run farm.');
        $this->assertIsString($shopResponse->json('seller.away_until'));
        $this->getJson('/api/listings')->assertOk()->assertJsonFragment(['id' => $listing->id]);

        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $this->actingAs($buyer)->postJson('/api/cart/items', [
            'listing_id' => $listing->id,
            'quantity' => 1,
        ])->assertStatus(409);

        $this->actingAs($buyer)->postJson('/api/checkout/quote', [
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
        ])->assertStatus(409);

        $seller->sellerProfile()->update(['away_until' => now('Asia/Manila')->subDay()]);
        $this->actingAs($buyer)->postJson('/api/cart/items', [
            'listing_id' => $listing->id,
            'quantity' => 1,
        ])->assertOk();
    }

    public function test_stopping_selling_hides_public_shop_and_listings_without_deleting_them(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $listing = $this->listing($seller);

        $this->actingAs($seller)->putJson('/api/seller/shop-settings', $this->settingsPayload([
            'selling_paused' => true,
        ]))->assertOk()->assertJsonPath('settings.selling_paused', true);

        $this->getJson("/api/sellers/{$seller->id}/shop")->assertNotFound();
        $this->getJson('/api/listings')->assertOk()->assertJsonMissing(['id' => $listing->id]);
        $this->assertDatabaseHas('livestock_listings', ['id' => $listing->id]);

        $this->actingAs($seller)->putJson('/api/seller/shop-settings', $this->settingsPayload())
            ->assertOk()
            ->assertJsonPath('settings.selling_paused', false);
        $this->getJson("/api/sellers/{$seller->id}/shop")->assertOk();

        $newSeller = User::factory()->create(['role' => Role::SELLER]);
        $newSeller->forceFill(['requires_verification_for_publication' => true])->save();
        $newSeller->sellerProfile()->create(['verification_status' => 'NOT_SUBMITTED', 'is_verified' => false]);
        $this->actingAs($newSeller)->putJson('/api/seller/shop-settings', $this->settingsPayload())
            ->assertOk()
            ->assertJsonPath('settings.selling_paused', false);
        $this->getJson("/api/sellers/{$newSeller->id}/shop")->assertNotFound();
    }

    public function test_opening_hours_require_a_consistent_unique_day_schedule(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $hours = $this->settingsPayload()['opening_hours'];
        $hours[0]['is_closed'] = true;
        $hours[0]['is_open_24_hours'] = true;

        $this->actingAs($seller)->putJson('/api/seller/shop-settings', $this->settingsPayload([
            'opening_hours' => $hours,
        ]))->assertUnprocessable()
            ->assertJsonValidationErrors('opening_hours.0.is_open_24_hours');

        $hours = $this->settingsPayload()['opening_hours'];
        $hours[1]['day_of_week'] = 0;
        $this->actingAs($seller)->putJson('/api/seller/shop-settings', $this->settingsPayload([
            'opening_hours' => $hours,
        ]))->assertUnprocessable()
            ->assertJsonValidationErrors('opening_hours.1.day_of_week');
    }

    private function settingsPayload(array $overrides = []): array
    {
        return array_replace([
            'shop_description' => 'A family-run farm.',
            'away_return_date' => null,
            'selling_paused' => false,
            'opening_hours' => collect(range(0, 6))->map(fn (int $day): array => [
                'day_of_week' => $day,
                'opening_time' => null,
                'closing_time' => null,
                'is_closed' => true,
                'is_open_24_hours' => false,
            ])->all(),
        ], $overrides);
    }

    private function listing(User $seller): LivestockListing
    {
        $category = Category::create([
            'name' => 'Availability livestock '.$seller->id,
            'slug' => 'availability-livestock-'.$seller->id,
        ]);

        return LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Farm goat',
            'quantity' => 3,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 1000,
            'status' => ListingStatus::ACTIVE,
        ]);
    }
}
