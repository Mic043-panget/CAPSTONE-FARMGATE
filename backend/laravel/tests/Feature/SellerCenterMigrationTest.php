<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class SellerCenterMigrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_additive_seller_center_schema_keeps_existing_shops_open_and_seeds_original_lessons(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $profile = $seller->sellerProfile()->create();

        $this->assertSame('OPEN', $profile->fresh()->shop_status);
        $this->assertSame(15, DB::table('seller_academy_lessons')->count());
        $this->assertSame(4, DB::table('seller_academy_lessons')->distinct()->count('module_key'));
        $this->assertSame(15, DB::table('seller_academy_lessons')->distinct()->count('sort_order'));
        $this->assertTrue(Schema::hasTable('seller_referral_codes'));
        $this->assertTrue(Schema::hasTable('seller_closure_requests'));
        $this->assertSame(0, DB::table('seller_referrals')->count());
    }
}
