<?php

namespace App\Http\Controllers\Api\Seller;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\SellerClosureReadiness;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SellerClosureController extends Controller
{
    public function request(Request $request, SellerClosureReadiness $readiness): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);
        $data = $request->validate([
            'password' => ['required', 'string', 'current_password:web'],
            'reason' => ['required', 'string', 'min:10', 'max:2000'],
        ]);

        $closureRequest = DB::transaction(function () use ($seller, $data, $readiness): object {
            $lockedSeller = User::query()->lockForUpdate()->findOrFail($seller->id);
            abort_unless($lockedSeller->role === Role::SELLER, 403);
            $profile = $lockedSeller->sellerProfile()->lockForUpdate()->first();
            abort_unless($profile, 409, 'Complete your seller profile before requesting shop closure.');
            abort_if($profile->shop_status !== 'OPEN', 409, 'This shop is already closed or has an active closure request.');
            abort_if(
                DB::table('seller_closure_requests')->where('active_seller_id', $lockedSeller->id)->exists(),
                409,
                'A shop closure request is already awaiting review.',
            );

            $counts = $readiness->counts((int) $lockedSeller->id);
            $readiness->assertClear($counts);

            $now = now();
            $id = DB::table('seller_closure_requests')->insertGetId([
                'seller_id' => $lockedSeller->id,
                'active_seller_id' => $lockedSeller->id,
                'status' => 'PENDING',
                'seller_reason' => trim($data['reason']),
                'outstanding_orders_at_request' => $counts['outstanding_orders'],
                'pending_payouts_at_request' => $counts['pending_payouts'],
                'open_disputes_at_request' => $counts['open_disputes'],
                'requested_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $profile->forceFill(['closure_requested_at' => $now, 'shop_status' => 'CLOSURE_PENDING'])->save();
            DB::table('seller_closure_request_histories')->insert([
                'closure_request_id' => $id,
                'actor_id' => $lockedSeller->id,
                'action' => 'REQUESTED',
                'to_status' => 'PENDING',
                'reason' => trim($data['reason']),
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            return DB::table('seller_closure_requests')->where('id', $id)->first();
        });

        return response()->json(['closure_request' => $closureRequest], 201);
    }
}
