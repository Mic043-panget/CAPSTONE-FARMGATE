<?php

namespace Tests\Feature;

use App\Enums\OrderStatus;
use App\Enums\Role;
use App\Models\Order;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class OrderPaymentTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('seller_private');
    }

    public function test_buyer_proof_requires_seller_review_and_can_be_replaced_after_rejection(): void
    {
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $otherBuyer = User::factory()->create(['role' => Role::BUYER]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $order = $this->qrOrder($buyer, $seller);

        $this->actingAs($otherBuyer)->post("/api/orders/{$order->id}/payment-proofs", [
            'proof' => UploadedFile::fake()->image('unauthorized-proof.png'),
        ])->assertForbidden();

        $firstProof = $this->actingAs($buyer)->post("/api/orders/{$order->id}/payment-proofs", [
            'proof' => UploadedFile::fake()->image('first-proof.png'),
        ])->assertCreated()
            ->assertJsonPath('payment_proof.status', 'PENDING')
            ->json('payment_proof');

        $this->assertDatabaseHas('orders', ['id' => $order->id, 'payment_status' => 'PENDING']);
        $this->actingAs($buyer)->post("/api/orders/{$order->id}/payment-proofs", [
            'proof' => UploadedFile::fake()->image('duplicate-proof.png'),
        ])->assertStatus(409);

        $this->actingAs($seller)->get($firstProof['image_url'])->assertOk();
        $this->actingAs(User::factory()->create(['role' => Role::SELLER]))
            ->get($firstProof['image_url'])
            ->assertForbidden();

        $this->actingAs($seller)->postJson("/api/orders/{$order->id}/payment-proofs/{$firstProof['id']}/reject", [
            'reason' => 'The transfer amount does not match the order.',
        ])->assertOk()
            ->assertJsonPath('order.payment_proof.status', 'REJECTED');
        $this->assertDatabaseHas('orders', ['id' => $order->id, 'payment_status' => 'PENDING']);

        $secondProof = $this->actingAs($buyer)->post("/api/orders/{$order->id}/payment-proofs", [
            'proof' => UploadedFile::fake()->image('corrected-proof.png'),
        ])->assertCreated()
            ->assertJsonPath('payment_proof.status', 'PENDING')
            ->json('payment_proof');

        $this->actingAs($seller)->postJson("/api/orders/{$order->id}/payment-proofs/{$secondProof['id']}/approve", [
            'funds_received_confirmed' => false,
        ])->assertUnprocessable();
        $this->actingAs($seller)->postJson("/api/orders/{$order->id}/payment-proofs/{$secondProof['id']}/approve", [
            'funds_received_confirmed' => true,
        ])->assertOk()
            ->assertJsonPath('order.payment_proof.status', 'APPROVED');
        $this->assertDatabaseHas('orders', ['id' => $order->id, 'payment_status' => 'PAID']);
        $this->assertDatabaseCount('order_payment_proofs', 2);

        $this->actingAs($seller)->postJson("/api/orders/{$order->id}/payment-proofs/{$secondProof['id']}/approve", [
            'funds_received_confirmed' => true,
        ])->assertStatus(409);
    }

    public function test_legacy_qr_order_without_snapshot_is_not_allowed_to_accept_new_proof(): void
    {
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $order = Order::create([
            'buyer_id' => $buyer->id,
            'seller_id' => $seller->id,
            'status' => OrderStatus::PENDING_CONFIRMATION,
            'payment_method' => 'GCASH',
            'payment_status' => 'PENDING',
            'total_amount' => 100,
        ]);

        $this->actingAs($buyer)->post("/api/orders/{$order->id}/payment-proofs", [
            'proof' => UploadedFile::fake()->image('legacy-proof.png'),
        ])->assertStatus(409);

        $this->assertDatabaseHas('orders', [
            'id' => $order->id,
            'payment_status' => 'PENDING',
            'payment_qr_path_snapshot' => null,
        ]);
        $this->assertDatabaseCount('order_payment_proofs', 0);
    }

    private function qrOrder(User $buyer, User $seller): Order
    {
        $qrPath = "seller-payment-qrs/{$seller->id}/order-qr.webp";
        Storage::disk('seller_private')->put($qrPath, 'private seller QR');

        return Order::create([
            'buyer_id' => $buyer->id,
            'seller_id' => $seller->id,
            'status' => OrderStatus::PENDING_CONFIRMATION,
            'payment_method' => 'GCASH',
            'payment_status' => 'PENDING',
            'payment_qr_path_snapshot' => $qrPath,
            'payment_qr_mime_type_snapshot' => 'image/webp',
            'total_amount' => 100,
        ]);
    }
}
