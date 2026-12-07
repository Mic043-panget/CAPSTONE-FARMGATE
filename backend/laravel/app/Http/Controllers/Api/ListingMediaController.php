<?php

namespace App\Http\Controllers\Api;

use App\Enums\ListingStatus;
use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\ProductImage;
use App\Models\User;
use App\Services\SystemSettingsService;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Storage;

class ListingMediaController extends Controller
{
    public function public(ProductImage $image, SystemSettingsService $settings): Response
    {
        $listing = $image->listing;
        $expirationDays = max(0, $settings->getInt('listing_expiration_days'));
        abort_unless(
            $image->storage_disk === 'seller_private'
                && $listing?->status === ListingStatus::ACTIVE
                && $listing->quantity > 0
                && $listing->isPubliclyVisible()
                && ($expirationDays === 0 || $listing->created_at?->gte(now()->subDays($expirationDays))),
            404,
        );

        return $this->imageResponse($image, 'seller_private');
    }

    public function seller(Request $request, ProductImage $image): Response
    {
        abort_unless($request->user()?->role === Role::SELLER, 403);
        abort_unless($image->storage_disk === 'seller_private'
            && $image->listing?->seller_id === $request->user()->id, 404);

        return $this->imageResponse($image, 'seller_private');
    }

    public function admin(Request $request, ProductImage $image): Response
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        abort_unless($image->storage_disk === 'seller_private', 404);

        return $this->imageResponse($image, 'seller_private');
    }

    public function publicShop(User $seller): Response
    {
        abort_unless($seller->isPubliclyVisibleSeller(), 404);
        $profile = $seller->sellerProfile;
        abort_unless($profile?->shop_image_path, 404);

        $disk = $seller->requires_verification_for_publication ? 'seller_private' : 'public';

        return $this->shopImageResponse($profile->shop_image_path, $disk);
    }

    public function publicShopBanner(User $seller): Response
    {
        abort_unless($seller->isPubliclyVisibleSeller(), 404);
        $profile = $seller->sellerProfile;
        abort_unless($profile?->shop_banner_path, 404);

        $disk = $seller->requires_verification_for_publication ? 'seller_private' : 'public';

        return $this->shopImageResponse($profile->shop_banner_path, $disk);
    }

    public function sellerShop(Request $request): Response
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);
        $profile = $seller->sellerProfile;
        abort_unless($profile?->shop_image_path, 404);

        $disk = $seller->requires_verification_for_publication ? 'seller_private' : 'public';

        return $this->shopImageResponse($profile->shop_image_path, $disk);
    }

    public function sellerShopBanner(Request $request): Response
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);
        $profile = $seller->sellerProfile;
        abort_unless($profile?->shop_banner_path, 404);

        $disk = $seller->requires_verification_for_publication ? 'seller_private' : 'public';

        return $this->shopImageResponse($profile->shop_banner_path, $disk);
    }

    public function adminShop(Request $request, User $seller): Response
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        abort_unless($seller->role === Role::SELLER, 404);
        $profile = $seller->sellerProfile;
        abort_unless($profile?->shop_image_path, 404);

        $disk = $seller->requires_verification_for_publication ? 'seller_private' : 'public';

        return $this->shopImageResponse($profile->shop_image_path, $disk);
    }

    private function imageResponse(ProductImage $image, string $diskName): Response
    {
        return $this->shopImageResponse((string) $image->getRawOriginal('url'), $diskName);
    }

    private function shopImageResponse(string $path, string $diskName): Response
    {
        $disk = Storage::disk($diskName);
        abort_unless($disk->exists($path), 404);

        return response($disk->get($path), 200, [
            'Content-Type' => 'image/webp',
            'Content-Disposition' => 'inline; filename="farmgate-image.webp"',
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
