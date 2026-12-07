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
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class SellerCenterFeaturesTest extends TestCase
{
    use RefreshDatabase;

    public function test_academy_progress_is_persistent_and_scoped_to_the_authenticated_seller(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $lessonId = (int) DB::table('seller_academy_lessons')->where('is_active', true)->value('id');

        $this->actingAs($seller)->getJson('/api/seller/academy')->assertOk()->assertJsonPath('total_count', 15);
        $this->actingAs($seller)->postJson("/api/seller/academy/lessons/{$lessonId}/start")->assertOk();
        $this->actingAs($seller)->postJson("/api/seller/academy/lessons/{$lessonId}/complete")->assertOk();
        $this->assertDatabaseHas('seller_academy_progress', [
            'seller_id' => $seller->id,
            'lesson_id' => $lessonId,
        ]);
        $this->assertSame(1, DB::table('seller_academy_progress')->where('seller_id', $seller->id)->whereNotNull('completed_at')->count());

        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $this->actingAs($buyer)->getJson('/api/seller/academy')->assertForbidden();
    }

    public function test_academy_content_changes_are_admin_only(): void
    {
        $lesson = DB::table('seller_academy_lessons')->where('is_active', true)->first();
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $admin = User::factory()->create(['role' => Role::ADMIN]);

        $this->actingAs($buyer)->getJson('/api/admin/seller-academy/lessons')->assertForbidden();
        $this->actingAs($admin)->getJson('/api/admin/seller-academy/lessons')->assertOk();
        $this->actingAs($admin)->putJson("/api/admin/seller-academy/lessons/{$lesson->id}", [
            'content' => 'Updated seller safety guidance.',
        ])->assertOk()->assertJsonPath('lesson.content', 'Updated seller safety guidance.');
    }

    public function test_shop_following_is_buyer_only_idempotent_and_rejects_private_shops(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create();
        $buyer = User::factory()->create(['role' => Role::BUYER]);

        $this->actingAs($buyer)->postJson("/api/sellers/{$seller->id}/follow")->assertOk()->assertJsonPath('followers_count', 1);
        $this->actingAs($buyer)->postJson("/api/sellers/{$seller->id}/follow")->assertOk()->assertJsonPath('followers_count', 1);
        $this->assertSame(1, DB::table('seller_shop_followers')->where('seller_id', $seller->id)->where('buyer_id', $buyer->id)->count());

        $privateSeller = User::factory()->create(['role' => Role::SELLER, 'requires_verification_for_publication' => true]);
        $privateSeller->sellerProfile()->create(['verification_status' => 'PENDING', 'is_verified' => false]);
        $this->actingAs($buyer)->postJson("/api/sellers/{$privateSeller->id}/follow")->assertNotFound();
        $sellerAccount = User::factory()->create(['role' => Role::SELLER]);
        $this->actingAs($sellerAccount)->postJson("/api/sellers/{$seller->id}/follow")->assertForbidden();
    }

    public function test_shop_announcements_are_published_and_only_notify_opted_in_followers(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->sellerProfile()->create(['shop_name' => 'Mindoro Farm']);
        $optedIn = User::factory()->create([
            'role' => Role::BUYER,
            'account_preferences' => ['shop_announcement_notifications' => true],
        ]);
        $optedOut = User::factory()->create(['role' => Role::BUYER]);
        $this->actingAs($optedIn)->postJson("/api/sellers/{$seller->id}/follow")->assertOk();
        $this->actingAs($optedOut)->postJson("/api/sellers/{$seller->id}/follow")->assertOk();

        $announcement = $this->actingAs($seller)->postJson('/api/seller/announcements', [
            'title' => 'New livestock this week',
            'message' => 'Freshly listed animals are available.',
        ])->assertCreated()->json('announcement');
        $this->actingAs($seller)->postJson("/api/seller/announcements/{$announcement['id']}/publish")
            ->assertOk()
            ->assertJsonPath('notified_followers', 1);

        $this->assertSame(1, DB::table('notifications')->where('notifiable_id', $optedIn->id)->count());
        $this->assertSame(0, DB::table('notifications')->where('notifiable_id', $optedOut->id)->count());
        $this->getJson("/api/sellers/{$seller->id}/announcements")
            ->assertOk()
            ->assertJsonPath('announcements.0.title', 'New livestock this week');
    }

    public function test_voucher_is_applied_once_and_discount_is_saved_on_the_order(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $listing = $this->listing($seller);
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $voucherInput = [
            'code' => 'FARM20',
            'discount_type' => 'PERCENT',
            'discount_value' => 20,
            'minimum_order_amount' => 0,
            'starts_at' => now()->subMinute()->toIso8601String(),
            'expires_at' => now()->addDay()->toIso8601String(),
        ];
        $this->actingAs($seller)->postJson('/api/seller/vouchers', $voucherInput)->assertCreated();
        $voucher = [['seller_id' => $seller->id, 'code' => 'farm20']];

        $this->actingAs($buyer)->postJson('/api/checkout/quote', [
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
            'seller_vouchers' => $voucher,
        ])->assertOk()->assertJsonPath('discount', '20.00');

        $order = $this->actingAs($buyer)->postJson('/api/checkout', [
            'idempotency_key' => 'checkout-voucher-first-001',
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
            'payment_method' => 'COD',
            'seller_vouchers' => $voucher,
        ])->assertOk()->json('order');

        $this->assertDatabaseHas('orders', ['id' => $order['id'], 'discount_amount' => '20.00']);
        $this->assertDatabaseHas('seller_voucher_redemptions', [
            'order_id' => $order['id'],
            'buyer_id' => $buyer->id,
            'discount_amount_cents' => 2000,
        ]);
        $this->actingAs($buyer)->postJson('/api/checkout', [
            'idempotency_key' => 'checkout-voucher-second-002',
            'listing_id' => $listing->id,
            'quantity' => 1,
            'delivery_method' => 'SELF_PICKUP',
            'payment_method' => 'COD',
            'seller_vouchers' => $voucher,
        ])->assertStatus(409);
    }

    public function test_referral_code_claims_are_buyer_only_and_not_issued_as_rewards(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $code = $this->actingAs($seller)->getJson('/api/seller/referral-code')->assertOk()->json('referral_code.code');

        $this->actingAs($buyer)->postJson('/api/seller/referrals/claim', ['code' => $code])
            ->assertCreated()
            ->assertJsonPath('rewards_enabled', false)
            ->assertJsonPath('referral.reward_status', 'UNQUALIFIED');
        $this->actingAs($buyer)->postJson('/api/seller/referrals/claim', ['code' => $code])->assertStatus(409);
        $this->assertDatabaseHas('seller_referral_codes', ['seller_id' => $seller->id, 'code' => $code, 'rewards_enabled' => false]);
        $this->assertSame(1, DB::table('seller_referrals')->where('referred_user_id', $buyer->id)->count());
    }

    public function test_disabled_referral_rewards_do_not_become_qualified_when_an_order_completes(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $now = now();
        $codeId = DB::table('seller_referral_codes')->insertGetId([
            'seller_id' => $seller->id,
            'code' => 'FGDISABLED01',
            'is_active' => true,
            'rewards_enabled' => false,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('seller_referrals')->insert([
            'referral_code_id' => $codeId,
            'seller_id' => $seller->id,
            'referrer_user_id' => $seller->id,
            'referred_user_id' => $buyer->id,
            'reward_status' => 'UNQUALIFIED',
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        $order = Order::create([
            'buyer_id' => $buyer->id,
            'seller_id' => $seller->id,
            'status' => OrderStatus::PENDING_CONFIRMATION,
            'payment_status' => 'UNPAID',
            'total_amount' => 100,
        ]);

        $order->forceFill([
            'status' => OrderStatus::COMPLETED,
            'payment_status' => 'PAID',
        ])->save();

        $this->assertDatabaseHas('seller_referrals', [
            'referred_user_id' => $buyer->id,
            'reward_status' => 'UNQUALIFIED',
            'qualifying_order_id' => null,
        ]);
    }

    public function test_shop_closure_requires_recent_password_and_admin_review_without_deleting_profile(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER, 'password' => 'password']);
        $profile = $seller->sellerProfile()->create();

        $this->actingAs($seller)->postJson('/api/seller/shop-closure-requests', [
            'password' => 'wrong-password',
            'reason' => 'I am closing my farm operation.',
        ])->assertUnprocessable()->assertJsonValidationErrors('password');
        $closure = $this->actingAs($seller)->postJson('/api/seller/shop-closure-requests', [
            'password' => 'password',
            'reason' => 'I am closing my farm operation.',
        ])->assertCreated()->json('closure_request');
        $this->assertSame('CLOSURE_PENDING', $profile->fresh()->shop_status);

        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $this->actingAs($admin)->postJson("/api/admin/seller-closure-requests/{$closure['id']}/decision", [
            'status' => 'APPROVED',
            'reason' => 'The outstanding operational checks are clear.',
        ])->assertOk();

        $this->assertSame('CLOSED', $profile->fresh()->shop_status);
        $this->assertDatabaseHas('seller_profiles', ['id' => $profile->id, 'user_id' => $seller->id]);
        $this->getJson("/api/sellers/{$seller->id}/shop")->assertNotFound();
    }

    private function listing(User $seller): LivestockListing
    {
        $category = Category::create([
            'name' => 'Seller Center livestock '.$seller->id,
            'slug' => 'seller-center-livestock-'.$seller->id,
        ]);

        return LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => 'Farm goat',
            'quantity' => 3,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 100,
            'status' => ListingStatus::ACTIVE,
        ]);
    }
}
