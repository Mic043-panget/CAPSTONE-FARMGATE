<?php

namespace Tests\Feature;

use App\Enums\ListingStatus;
use App\Enums\PricingType;
use App\Enums\Role;
use App\Models\Category;
use App\Models\LivestockListing;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ListingDeliveryEstimateTest extends TestCase
{
    use RefreshDatabase;

    public function test_buyer_can_get_batched_route_estimates_without_exposing_address_coordinates(): void
    {
        Cache::flush();
        Http::fake([
            'https://router.project-osrm.org/table/v1/driving/*' => Http::response([
                'code' => 'Ok',
                'distances' => [[12500]],
                'durations' => [[2400]],
            ]),
        ]);

        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create([
            'latitude' => 12.6,
            'longitude' => 121.1,
            'pickup_location_confirmed' => true,
        ]);
        $category = Category::create(['name' => 'Cattle', 'slug' => 'delivery-estimate-cattle']);
        $listings = collect(['First route listing', 'Second route listing'])->map(fn (string $name) => LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => $name,
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 50000,
            'status' => ListingStatus::ACTIVE,
        ]));
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $address = $buyer->buyerAddresses()->create([
            'label' => 'Home',
            'recipient_name' => 'Private Buyer',
            'phone_number' => '09171234567',
            'province' => 'Oriental Mindoro',
            'city_municipality' => 'Bongabong',
            'postal_code' => '5211',
            'street_address' => 'Private residential street address',
            'latitude' => 12.7,
            'longitude' => 121.2,
            'is_default' => true,
        ]);

        $response = $this->actingAs($buyer)->postJson('/api/listings/delivery-estimates', [
            'address_id' => $address->id,
            'listing_ids' => $listings->pluck('id')->all(),
        ])->assertOk()
            ->assertJsonPath("estimates.{$listings[0]->id}.distance_km", 12.5)
            ->assertJsonPath("estimates.{$listings[0]->id}.travel_minutes", 40)
            ->assertJsonPath("estimates.{$listings[1]->id}.distance_km", 12.5)
            ->assertJsonMissingPath("estimates.{$listings[0]->id}.pickup_coordinates")
            ->assertJsonMissingPath("estimates.{$listings[0]->id}.delivery_coordinates");

        $this->assertStringNotContainsString('Private residential street address', $response->getContent());
        $this->assertStringNotContainsString('12.7', $response->getContent());
        Http::assertSentCount(1);
        Http::assertSent(fn ($request): bool => str_contains($request->url(), '/table/v1/driving/'));
    }

    public function test_only_buyers_can_request_estimates_for_their_own_saved_addresses(): void
    {
        Http::fake();
        $owner = User::factory()->create(['role' => Role::BUYER]);
        $address = $owner->buyerAddresses()->create([
            'label' => 'Home',
            'recipient_name' => 'Private Buyer',
            'phone_number' => '09171234567',
            'province' => 'Oriental Mindoro',
            'city_municipality' => 'Bongabong',
            'postal_code' => '5211',
            'street_address' => 'Private residential street address',
            'latitude' => 12.7,
            'longitude' => 121.2,
            'is_default' => true,
        ]);
        $payload = ['address_id' => $address->id, 'listing_ids' => [1]];

        $this->actingAs(User::factory()->create(['role' => Role::SELLER]))
            ->postJson('/api/listings/delivery-estimates', $payload)
            ->assertForbidden();
        $this->actingAs(User::factory()->create(['role' => Role::BUYER]))
            ->postJson('/api/listings/delivery-estimates', $payload)
            ->assertNotFound();

        Http::assertNothingSent();
    }
}
