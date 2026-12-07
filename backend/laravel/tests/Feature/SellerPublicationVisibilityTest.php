<?php

namespace Tests\Feature;

use App\Enums\ListingStatus;
use App\Enums\PricingType;
use App\Enums\Role;
use App\Models\Category;
use App\Models\LivestockListing;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class SellerPublicationVisibilityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('seller_private');
    }

    public function test_new_seller_visibility_requires_approval_without_changing_legacy_seller_visibility(): void
    {
        $category = Category::create(['name' => 'Visibility Goats', 'slug' => 'visibility-goats']);
        $legacySeller = User::factory()->create(['role' => Role::SELLER]);
        $legacySeller->sellerProfile()->create([
            'verification_status' => 'NOT_SUBMITTED',
            'is_verified' => false,
        ]);
        $legacyListing = $this->listing($legacySeller, $category, 'Legacy listing');

        $newSeller = User::factory()->create(['role' => Role::SELLER]);
        $newSeller->forceFill(['requires_verification_for_publication' => true])->save();
        $newSeller->sellerProfile()->create([
            'verification_status' => 'NOT_SUBMITTED',
            'is_verified' => false,
        ]);
        $newListing = $this->listing($newSeller, $category, 'New private listing');

        $this->getJson("/api/sellers/{$legacySeller->id}/shop")->assertOk();
        $this->getJson("/api/sellers/{$newSeller->id}/shop")->assertNotFound();
        $publicListings = $this->getJson('/api/listings')->assertOk();
        $this->assertSame([$legacyListing->id], collect($publicListings->json('data'))->pluck('id')->all());

        $newSeller->sellerProfile()->update([
            'verification_status' => 'VERIFIED',
            'is_verified' => true,
        ]);
        $this->getJson("/api/sellers/{$newSeller->id}/shop")->assertOk();

        $newSeller->sellerProfile()->update([
            'verification_status' => 'REJECTED',
            'is_verified' => false,
        ]);
        $this->getJson("/api/sellers/{$newSeller->id}/shop")->assertNotFound();
        $publicListingsAfterRejection = $this->getJson('/api/listings')->assertOk();
        $this->assertSame([$legacyListing->id], collect($publicListingsAfterRejection->json('data'))->pluck('id')->all());
    }

    public function test_private_shop_and_listing_media_require_authorized_access_and_publication(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $seller->forceFill(['requires_verification_for_publication' => true])->save();
        $category = Category::create(['name' => 'Private Media Goats', 'slug' => 'private-media-goats']);
        $this->actingAs($seller)->postJson('/api/seller/listings', [
            'category_id' => $category->id,
            'name' => 'External image attempt',
            'quantity' => 3,
            'pricing_type' => PricingType::PER_HEAD->value,
            'price_per_head' => 120,
            'images' => ['https://images.example.test/private.webp'],
        ])->assertUnprocessable()->assertJsonValidationErrors('images');

        $profile = $seller->sellerProfile()->create([
            'shop_image_path' => 'seller-shops/private-shop.webp',
            'verification_status' => 'PENDING',
            'is_verified' => false,
        ]);
        Storage::disk('seller_private')->put($profile->shop_image_path, 'shop-image');

        $listing = $this->listing($seller, $category, 'Private listing');
        $image = $listing->images()->create(['url' => 'listing-images/private-listing.webp']);
        $image->forceFill(['storage_disk' => 'seller_private'])->save();
        Storage::disk('seller_private')->put($image->getRawOriginal('url'), 'listing-image');

        $this->get("/api/sellers/{$seller->id}/shop-image")->assertNotFound();
        $this->actingAs($seller)->get('/api/seller/shop-image')->assertOk();
        $this->get("/api/listing-media/{$image->id}")->assertNotFound();
        $this->actingAs($seller)->get("/api/seller/listing-media/{$image->id}")->assertOk();

        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $this->actingAs($buyer)->get("/api/seller/listing-media/{$image->id}")->assertForbidden();
        $this->actingAs($buyer)->get("/api/admin/sellers/{$seller->id}/shop-image")->assertForbidden();
        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $this->actingAs($admin)->get("/api/admin/sellers/{$seller->id}/shop-image")->assertOk();
        $this->actingAs($admin)->get("/api/admin/listing-media/{$image->id}")->assertOk();

        $seller->sellerProfile()->update([
            'verification_status' => 'VERIFIED',
            'is_verified' => true,
        ]);
        $this->get("/api/sellers/{$seller->id}/shop-image")
            ->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private');
        $this->get("/api/listing-media/{$image->id}")->assertOk();

        $listing->update(['status' => ListingStatus::DRAFT]);
        $this->get("/api/listing-media/{$image->id}")->assertNotFound();
        $listing->update(['status' => ListingStatus::ACTIVE, 'quantity' => 0]);
        $this->get("/api/listing-media/{$image->id}")->assertNotFound();
    }

    private function listing(User $seller, Category $category, string $name): LivestockListing
    {
        return LivestockListing::create([
            'seller_id' => $seller->id,
            'category_id' => $category->id,
            'name' => $name,
            'quantity' => 3,
            'pricing_type' => PricingType::PER_HEAD,
            'price_per_head' => 120,
            'status' => ListingStatus::ACTIVE,
        ]);
    }
}
