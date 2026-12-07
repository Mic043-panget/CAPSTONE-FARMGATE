<?php

namespace Tests\Feature;

use App\Enums\ListingStatus;
use App\Enums\OrderStatus;
use App\Enums\PricingType;
use App\Enums\Role;
use App\Models\Category;
use App\Models\LivestockListing;
use App\Models\Order;
use App\Models\SellerCashCollection;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class DirectOrderFulfillmentTest extends TestCase
{
    use RefreshDatabase;

    public function test_seller_delivery_requires_availability_and_runs_without_a_rider(): void
    {
        Storage::fake('delivery_proofs');
        Http::fake(['https://router.project-osrm.org/*' => Http::response(['code' => 'Ok', 'routes' => [['distance' => 5000]]])]);
        [$buyer, $seller, $listing] = $this->createActorsAndListing();
        $listing->images()->create([
            'url' => 'https://farmgate.test/goat.jpg',
            'alt_text' => 'Goat',
            'sort_order' => 0,
        ]);
        $seller->sellerProfile()->create([
            'latitude' => 12.7771,
            'longitude' => 121.3654,
            'pickup_location_confirmed' => true,
            'seller_delivery_enabled' => false,
        ]);
        $deliveryRequest = $this->deliveryRequest($listing->id);

        $this->actingAs($buyer)->postJson('/api/checkout/quote', $deliveryRequest)
            ->assertOk()
            ->assertJsonPath('delivery_method_available', false)
            ->assertJsonPath('seller_delivery_available', false)
            ->assertJsonPath('available_delivery_methods', ['SELF_PICKUP', 'STANDARD_DELIVERY']);

        $seller->sellerProfile()->update(['seller_delivery_enabled' => true, 'pickup_instructions' => 'Use the north gate.']);
        $quote = $this->actingAs($buyer)->postJson('/api/checkout/quote', $deliveryRequest)
            ->assertOk()
            ->assertJsonPath('seller_delivery_available', true);
        $checkout = $this->actingAs($buyer)->postJson('/api/checkout', [
            'idempotency_key' => 'checkout-seller-delivery-001',
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELLER_DELIVERY',
            'payment_method' => 'COD',
            'shipping_address' => [
                'recipient_name' => 'Buyer Name',
                'phone_number' => '09123456789',
                'province' => 'Oriental Mindoro',
                'city_municipality' => 'Bongabong',
                'barangay' => 'Poblacion',
                'postal_code' => '5211',
                'street_address' => '1 Buyer Street',
                'latitude' => 12.7321,
                'longitude' => 121.3654,
            ],
            'delivery_quote_token' => $quote->json('delivery_quote_token'),
        ])->assertOk()->assertJsonPath('order.delivery_method', 'SELLER_DELIVERY');
        $order = Order::query()->findOrFail($checkout->json('order.id'));
        $this->assertDatabaseHas('order_fulfillments', ['order_id' => $order->id, 'status' => 'PENDING']);
        $this->assertDatabaseMissing('deliveries', ['order_id' => $order->id]);

        $this->advanceSellerToReady($seller, $order);
        $this->actingAs($seller)->patchJson('/api/orders/'.$order->id.'/status', ['status' => 'FULFILLING'])->assertUnprocessable();
        $this->actingAs($seller)->postJson('/api/orders/'.$order->id.'/seller-delivery/start')
            ->assertOk()
            ->assertJsonPath('order.fulfillment.status', 'OUT_FOR_DELIVERY');
        $this->assertDatabaseMissing('deliveries', ['order_id' => $order->id]);

        $this->actingAs($seller)->post('/api/orders/'.$order->id.'/seller-delivery/proof', [
            'photo' => UploadedFile::fake()->image('delivery.jpg'),
            'recipient_name' => 'Maria Santos',
            'captured_at' => now()->toISOString(),
            'payment_received' => '1',
            'livestock_delivered' => '1',
        ])->assertOk()
            ->assertJsonPath('order.fulfillment.status', 'AWAITING_BUYER_CONFIRMATION')
            ->assertJsonPath('order.payment_status', 'PAID');

        $collection = SellerCashCollection::query()->where('order_id', $order->id)->firstOrFail();
        $this->assertSame((int) round((float) $order->total_amount * 100), $collection->amount_cents);
        $this->assertSame('DIRECT_SELLER_COLLECTION_REQUIRES_REVIEW', $collection->settlement_status);
        $this->assertDatabaseMissing('cod_collections', ['order_id' => $order->id]);
        $this->assertDatabaseMissing('seller_payouts', ['order_id' => $order->id]);

        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $this->actingAs($admin)->getJson('/api/admin/cod/summary')
            ->assertOk()
            ->assertJsonPath('direct_seller_cash_collections_awaiting_review.count', 1)
            ->assertJsonPath('direct_seller_cash_collections_awaiting_review.amount_cents', $collection->amount_cents)
            ->assertJsonPath('remittances_awaiting_review.count', 0)
            ->assertJsonPath('seller_payouts_pending.count', 0);
        $this->actingAs($admin)->getJson('/api/admin/seller-cash-collections')
            ->assertOk()
            ->assertJsonPath('seller_cash_collections.data.0.reference', $collection->reference)
            ->assertJsonPath('seller_cash_collections.data.0.amount_cents', $collection->amount_cents)
            ->assertJsonPath('seller_cash_collections.data.0.seller.id', $seller->id);
        $this->actingAs($admin)->getJson('/api/admin/orders/'.$order->id)
            ->assertOk()
            ->assertJsonPath('order.fulfillment.status', 'AWAITING_BUYER_CONFIRMATION')
            ->assertJsonPath('order.seller_cash_collection.reference', $collection->reference)
            ->assertJsonMissingPath('order.fulfillment.delivery_proof_path');
        $this->actingAs($admin)->getJson('/api/dashboard/admin')
            ->assertOk()
            ->assertJsonPath('summary.total_sales', '0.00');

        $proofUrl = $this->actingAs($buyer)->getJson('/api/orders/'.$order->id)
            ->assertOk()
            ->assertJsonPath('order.fulfillment.buyer_can_confirm_receipt', true)
            ->assertJsonPath('order.items.0.listing.images.0.url', 'https://farmgate.test/goat.jpg')
            ->json('order.fulfillment.proof_url');
        $proofResponse = $this->actingAs($buyer)->get($proofUrl)->assertOk();
        $this->assertStringContainsString('private', $proofResponse->headers->get('Cache-Control'));
        $this->assertStringContainsString('no-store', $proofResponse->headers->get('Cache-Control'));
        $otherBuyer = User::factory()->create(['role' => Role::BUYER]);
        $this->actingAs($otherBuyer)->get($proofUrl)->assertForbidden();

        $this->actingAs($buyer)->postJson('/api/orders/'.$order->id.'/confirm-receipt')
            ->assertOk()
            ->assertJsonPath('order.status', OrderStatus::COMPLETED->value)
            ->assertJsonPath('order.fulfillment.status', 'CONFIRMED');
        $this->assertSame(OrderStatus::COMPLETED, $order->fresh()->status);
        $this->actingAs($admin)->getJson('/api/dashboard/admin')
            ->assertOk()
            ->assertJsonPath('summary.total_sales', number_format((float) $order->total_amount, 2, '.', ''));
    }

    public function test_pickup_handover_records_direct_cash_and_an_open_issue_blocks_receipt_confirmation(): void
    {
        [$buyer, $seller, $listing] = $this->createActorsAndListing();
        $checkout = $this->actingAs($buyer)->postJson('/api/checkout', [
            'idempotency_key' => 'checkout-pickup-handover-001',
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
            'payment_method' => 'COD',
            'buyer_contact' => ['phone_number' => '09123456789'],
        ])->assertOk()
            ->assertJsonMissingPath('order.shipping_address.latitude');
        $order = Order::query()->findOrFail($checkout->json('order.id'));

        $this->advanceSellerToReady($seller, $order);
        $this->actingAs($seller)->postJson('/api/orders/'.$order->id.'/seller-pickup/handover', [
            'payment_received' => true,
        ])->assertOk()
            ->assertJsonPath('order.fulfillment.status', 'AWAITING_BUYER_CONFIRMATION')
            ->assertJsonPath('order.payment_status', 'PAID');
        $this->assertDatabaseHas('seller_cash_collections', [
            'order_id' => $order->id,
            'seller_id' => $seller->id,
            'amount_cents' => 20000,
        ]);

        $this->actingAs($buyer)->postJson('/api/orders/'.$order->id.'/complaint', [
            'reason' => 'Animal was not included in the delivery',
            'description' => 'One animal was missing at pickup.',
        ])->assertCreated();
        $this->actingAs($buyer)->getJson('/api/orders/'.$order->id)
            ->assertOk()
            ->assertJsonPath('order.fulfillment.buyer_can_confirm_receipt', false);
        $this->actingAs($buyer)->postJson('/api/orders/'.$order->id.'/confirm-receipt')->assertStatus(409);
        $this->assertSame(OrderStatus::FULFILLING, $order->fresh()->status);

        $this->actingAs($seller)->postJson('/api/orders/'.$order->id.'/seller-pickup/handover', [
            'payment_received' => true,
        ])->assertStatus(409);
        $this->assertDatabaseCount('seller_cash_collections', 1);
    }

    public function test_direct_order_cannot_be_completed_through_the_generic_status_endpoint(): void
    {
        [$buyer, $seller, $listing] = $this->createActorsAndListing();
        $checkout = $this->actingAs($buyer)->postJson('/api/checkout', [
            'idempotency_key' => 'checkout-generic-status-001',
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
        ])->assertOk();
        $order = Order::query()->findOrFail($checkout->json('order.id'));

        $this->actingAs($seller)->patchJson('/api/orders/'.$order->id.'/status', ['status' => 'COMPLETED'])
            ->assertUnprocessable();
        $this->actingAs($seller)->patchJson('/api/orders/'.$order->id.'/status', ['status' => 'FULFILLING'])
            ->assertUnprocessable();
        $this->assertSame(OrderStatus::PENDING_CONFIRMATION, $order->fresh()->status);
    }

    /**
     * @return array{User, User, LivestockListing}
     */
    private function createActorsAndListing(): array
    {
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $category = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $listing = LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Bongabong Goat',
            'quantity' => 3,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 200,
            'status' => ListingStatus::ACTIVE,
        ]);

        return [$buyer, $seller, $listing];
    }

    private function advanceSellerToReady(User $seller, Order $order): void
    {
        $this->actingAs($seller)->patchJson('/api/orders/'.$order->id.'/status', ['status' => 'CONFIRMED'])->assertOk();
        $this->actingAs($seller)->patchJson('/api/orders/'.$order->id.'/status', ['status' => 'PREPARING'])->assertOk();
        $this->actingAs($seller)->patchJson('/api/orders/'.$order->id.'/status', ['status' => 'READY_FOR_PICKUP'])->assertOk();
    }

    /**
     * @return array<string, mixed>
     */
    private function deliveryRequest(int $listingId): array
    {
        return [
            'listing_id' => $listingId,
            'quantity' => 1,
            'delivery_method' => 'SELLER_DELIVERY',
            'latitude' => 12.7321,
            'longitude' => 121.3654,
            'shipping_address' => [
                'street_address' => '1 Buyer Street',
                'barangay' => 'Poblacion',
                'city_municipality' => 'Bongabong',
                'province' => 'Oriental Mindoro',
                'postal_code' => '5211',
            ],
        ];
    }
}
