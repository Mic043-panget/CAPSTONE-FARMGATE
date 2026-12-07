<?php

namespace App\Http\Controllers\Api\Seller;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Notifications\ShopAnnouncementNotification;
use App\Services\NotificationDispatchService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class SellerCenterController extends Controller
{
    public function overview(Request $request): JsonResponse
    {
        $seller = $this->seller($request);
        $code = $this->getOrCreateReferralCode((int) $seller->id);

        return response()->json([
            'shop_status' => $seller->sellerProfile?->shop_status ?? 'OPEN',
            'followers_count' => DB::table('seller_shop_followers')->where('seller_id', $seller->id)->count(),
            'announcements' => DB::table('seller_announcements')->where('seller_id', $seller->id)->latest()->limit(20)->get(),
            'vouchers' => DB::table('seller_vouchers')->where('seller_id', $seller->id)->orderByDesc('id')->get(),
            'referral_code' => $code,
            'referrals' => DB::table('seller_referrals')
                ->where('seller_id', $seller->id)
                ->orderByDesc('id')
                ->limit(50)
                ->get(['id', 'reward_status', 'qualified_at', 'created_at']),
            'closure_request' => DB::table('seller_closure_requests')
                ->where('seller_id', $seller->id)
                ->orderByDesc('id')
                ->first(),
        ]);
    }

    public function followerCount(User $seller): JsonResponse
    {
        abort_unless($seller->role === Role::SELLER && $seller->isPubliclyVisibleSeller(), 404);

        return response()->json(['followers_count' => DB::table('seller_shop_followers')->where('seller_id', $seller->id)->count()]);
    }

    public function follow(Request $request, User $seller): JsonResponse
    {
        abort_unless($request->user()?->role === Role::BUYER, 403);
        abort_unless($seller->role === Role::SELLER && $seller->isPubliclyVisibleSeller(), 404);
        abort_if($seller->id === $request->user()->id, 422, 'You cannot follow your own shop.');

        DB::table('seller_shop_followers')->insertOrIgnore([
            'seller_id' => $seller->id,
            'buyer_id' => $request->user()->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json([
            'following' => true,
            'followers_count' => DB::table('seller_shop_followers')->where('seller_id', $seller->id)->count(),
        ]);
    }

    public function unfollow(Request $request, User $seller): JsonResponse
    {
        abort_unless($request->user()?->role === Role::BUYER, 403);
        abort_unless($seller->role === Role::SELLER, 404);

        DB::table('seller_shop_followers')->where('seller_id', $seller->id)->where('buyer_id', $request->user()->id)->delete();

        return response()->json([
            'following' => false,
            'followers_count' => DB::table('seller_shop_followers')->where('seller_id', $seller->id)->count(),
        ]);
    }

    public function publicAnnouncements(User $seller): JsonResponse
    {
        abort_unless($seller->role === Role::SELLER && $seller->isPubliclyVisibleSeller(), 404);

        return response()->json([
            'announcements' => DB::table('seller_announcements')
                ->where('seller_id', $seller->id)
                ->where('publication_status', 'PUBLISHED')
                ->whereNotNull('published_at')
                ->orderByDesc('published_at')
                ->limit(20)
                ->get(['id', 'title', 'message', 'published_at']),
        ]);
    }

    public function createAnnouncement(Request $request): JsonResponse
    {
        $seller = $this->seller($request);
        $data = $request->validate([
            'title' => ['required', 'string', 'max:160'],
            'message' => ['required', 'string', 'max:4000'],
        ]);
        $id = DB::table('seller_announcements')->insertGetId([
            'seller_id' => $seller->id,
            'title' => trim($data['title']),
            'message' => trim($data['message']),
            'publication_status' => 'DRAFT',
            'notification_status' => 'NOT_SENT',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['announcement' => DB::table('seller_announcements')->where('id', $id)->first()], 201);
    }

    public function publishAnnouncement(Request $request, int $announcementId, NotificationDispatchService $notifications): JsonResponse
    {
        $seller = $this->seller($request);
        abort_unless($seller->isPubliclyVisibleSeller(), 403, 'Shop announcements are available after seller verification.');

        $recipients = DB::transaction(function () use ($seller, $announcementId): array {
            $announcement = DB::table('seller_announcements')->where('id', $announcementId)->lockForUpdate()->first();
            abort_unless($announcement && (int) $announcement->seller_id === (int) $seller->id, 404);
            abort_unless(
                $announcement->publication_status === 'DRAFT'
                    || ($announcement->publication_status === 'PUBLISHED' && $announcement->notification_status === 'QUEUED'),
                409,
                'Only draft or queued announcements can be published.',
            );

            if ($announcement->publication_status === 'DRAFT') {
                DB::table('seller_announcements')->where('id', $announcementId)->update([
                    'publication_status' => 'PUBLISHED',
                    'notification_status' => 'QUEUED',
                    'published_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            return User::query()
                ->whereIn('id', DB::table('seller_shop_followers')->select('buyer_id')->where('seller_id', $seller->id))
                ->where('role', Role::BUYER)
                ->get(['id', 'name', 'account_preferences'])
                ->filter(fn (User $buyer): bool => $buyer->accountPreferenceEnabled('shop_announcement_notifications', false))
                ->all();
        });
        $announcementTitle = (string) DB::table('seller_announcements')->where('id', $announcementId)->value('title');

        foreach ($recipients as $recipient) {
            $notifications->send($recipient, new ShopAnnouncementNotification(
                (int) $seller->id,
                (string) ($seller->sellerProfile?->shop_name ?: $seller->name),
                $announcementId,
                $announcementTitle,
            ));
        }

        DB::table('seller_announcements')->where('id', $announcementId)->update([
            'notification_status' => 'SENT',
            'updated_at' => now(),
        ]);

        return response()->json(['message' => 'Announcement published.', 'notified_followers' => count($recipients)]);
    }

    public function createVoucher(Request $request): JsonResponse
    {
        $seller = $this->seller($request);
        abort_unless($seller->isPubliclyVisibleSeller(), 403, 'Vouchers are available after seller verification.');
        $request->merge(['code' => Str::upper(trim((string) $request->input('code', '')))]);

        $data = $request->validate([
            'code' => ['required', 'string', 'alpha_dash:ascii', 'min:4', 'max:40', Rule::unique('seller_vouchers', 'code')->where('seller_id', $seller->id)],
            'discount_type' => ['required', 'in:FIXED,PERCENT'],
            'discount_value' => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'minimum_order_amount' => ['sometimes', 'numeric', 'min:0', 'max:10000000'],
            'maximum_discount' => ['nullable', 'numeric', 'gt:0', 'max:1000000'],
            'redemption_limit' => ['nullable', 'integer', 'min:1', 'max:1000000'],
            'starts_at' => ['required', 'date'],
            'expires_at' => ['required', 'date', 'after:starts_at'],
        ]);
        abort_if($data['discount_type'] === 'PERCENT' && (float) $data['discount_value'] > 100, 422, 'Percentage discounts cannot exceed 100%.');

        $id = DB::table('seller_vouchers')->insertGetId([
            'seller_id' => $seller->id,
            'code' => Str::upper($data['code']),
            'discount_type' => $data['discount_type'],
            'discount_value' => $data['discount_value'],
            'minimum_order_amount' => $data['minimum_order_amount'] ?? 0,
            'maximum_discount' => $data['maximum_discount'] ?? null,
            'redemption_limit' => $data['redemption_limit'] ?? null,
            'starts_at' => $data['starts_at'],
            'expires_at' => $data['expires_at'],
            'status' => 'ACTIVE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['voucher' => DB::table('seller_vouchers')->where('id', $id)->first()], 201);
    }

    public function updateVoucherStatus(Request $request, int $voucherId): JsonResponse
    {
        $seller = $this->seller($request);
        $data = $request->validate(['status' => ['required', 'in:ACTIVE,PAUSED']]);
        abort_unless($data['status'] !== 'ACTIVE' || $seller->isPubliclyVisibleSeller(), 403, 'A private shop cannot activate vouchers.');

        $updated = DB::table('seller_vouchers')->where('id', $voucherId)->where('seller_id', $seller->id)->update([
            'status' => $data['status'],
            'updated_at' => now(),
        ]);
        abort_unless($updated, 404);

        return response()->json(['message' => 'Voucher status updated.']);
    }

    public function referralCode(Request $request): JsonResponse
    {
        return response()->json(['referral_code' => $this->getOrCreateReferralCode((int) $this->seller($request)->id)]);
    }

    public function claimReferral(Request $request): JsonResponse
    {
        $buyer = $request->user();
        abort_unless($buyer?->role === Role::BUYER, 403);
        $data = $request->validate(['code' => ['required', 'string', 'max:24']]);

        $referral = DB::transaction(function () use ($buyer, $data): object {
            $code = DB::table('seller_referral_codes')
                ->where('code', Str::upper(trim($data['code'])))
                ->where('is_active', true)
                ->lockForUpdate()
                ->first();
            abort_unless($code, 404, 'Referral code not found.');
            abort_if((int) $code->seller_id === (int) $buyer->id, 422, 'You cannot use your own referral code.');
            abort_if(DB::table('orders')->where('buyer_id', $buyer->id)->exists(), 422, 'Referral codes can only be claimed before placing an order.');
            abort_if(DB::table('seller_referrals')->where('referred_user_id', $buyer->id)->exists(), 409, 'A referral code has already been claimed for this account.');

            $id = DB::table('seller_referrals')->insertGetId([
                'referral_code_id' => $code->id,
                'seller_id' => $code->seller_id,
                'referrer_user_id' => $code->seller_id,
                'referred_user_id' => $buyer->id,
                'reward_status' => 'UNQUALIFIED',
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            return DB::table('seller_referrals')->where('id', $id)->first();
        });

        return response()->json(['referral' => $referral, 'rewards_enabled' => false], 201);
    }

    private function seller(Request $request): User
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        return $seller;
    }

    private function getOrCreateReferralCode(int $sellerId): object
    {
        $existing = DB::table('seller_referral_codes')->where('seller_id', $sellerId)->first();
        if ($existing) {
            return $existing;
        }

        return DB::transaction(function () use ($sellerId): object {
            User::query()->lockForUpdate()->findOrFail($sellerId);
            $existing = DB::table('seller_referral_codes')->where('seller_id', $sellerId)->lockForUpdate()->first();
            if ($existing) {
                return $existing;
            }

            do {
                $code = 'FG'.Str::upper(Str::random(10));
            } while (DB::table('seller_referral_codes')->where('code', $code)->exists());

            $id = DB::table('seller_referral_codes')->insertGetId([
                'seller_id' => $sellerId,
                'code' => $code,
                'is_active' => true,
                'rewards_enabled' => false,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            return DB::table('seller_referral_codes')->where('id', $id)->first();
        });
    }
}
