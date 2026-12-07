<?php

namespace App\Http\Controllers\Api\Admin;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Notifications\ShopClosureStatusNotification;
use App\Services\NotificationDispatchService;
use App\Services\SellerClosureReadiness;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SellerCenterAdminController extends Controller
{
    public function academyLessons(Request $request): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);

        return response()->json([
            'lessons' => DB::table('seller_academy_lessons')->orderBy('sort_order')->get(),
        ]);
    }

    public function updateAcademyLesson(Request $request, int $lessonId): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        $data = $request->validate([
            'title' => ['sometimes', 'required', 'string', 'max:160'],
            'module_key' => ['sometimes', 'required', 'string', 'max:40', 'alpha_dash:ascii'],
            'content' => ['sometimes', 'required', 'string', 'max:20000'],
            'estimated_minutes' => ['sometimes', 'required', 'integer', 'min:1', 'max:240'],
            'sort_order' => ['sometimes', 'required', 'integer', 'min:1', 'max:65535', 'unique:seller_academy_lessons,sort_order,'.$lessonId],
            'is_active' => ['sometimes', 'required', 'boolean'],
        ]);
        abort_if($data === [], 422, 'Choose at least one lesson field to update.');
        $updated = DB::table('seller_academy_lessons')->where('id', $lessonId)->update(array_merge($data, ['updated_at' => now()]));
        abort_unless($updated, 404);

        return response()->json(['lesson' => DB::table('seller_academy_lessons')->where('id', $lessonId)->first()]);
    }

    public function closureRequests(Request $request): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);

        return response()->json([
            'closure_requests' => DB::table('seller_closure_requests')
                ->join('users as sellers', 'sellers.id', '=', 'seller_closure_requests.seller_id')
                ->where('seller_closure_requests.status', 'PENDING')
                ->orderBy('seller_closure_requests.requested_at')
                ->get([
                    'seller_closure_requests.id',
                    'seller_closure_requests.seller_id',
                    'sellers.name as seller_name',
                    'sellers.email as seller_email',
                    'seller_closure_requests.status',
                    'seller_closure_requests.seller_reason',
                    'seller_closure_requests.outstanding_orders_at_request',
                    'seller_closure_requests.pending_payouts_at_request',
                    'seller_closure_requests.open_disputes_at_request',
                    'seller_closure_requests.requested_at',
                ]),
        ]);
    }

    public function decideClosureRequest(Request $request, int $requestId, NotificationDispatchService $notifications, SellerClosureReadiness $readiness): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        $data = $request->validate([
            'status' => ['required', 'in:APPROVED,REJECTED'],
            'reason' => ['required', 'string', 'min:5', 'max:2000'],
        ]);

        $result = DB::transaction(function () use ($request, $requestId, $data, $readiness): array {
            $closure = DB::table('seller_closure_requests')->where('id', $requestId)->lockForUpdate()->first();
            abort_unless($closure, 404);
            abort_unless($closure->status === 'PENDING' && $closure->active_seller_id !== null, 409, 'This closure request has already been reviewed.');
            $seller = User::query()->lockForUpdate()->findOrFail($closure->seller_id);
            abort_unless($seller->role === Role::SELLER, 409, 'The account is no longer a seller.');
            if ($data['status'] === 'APPROVED') {
                $readiness->assertClear($readiness->counts((int) $seller->id));
            }
            $now = now();

            DB::table('seller_closure_requests')->where('id', $closure->id)->update([
                'status' => $data['status'],
                'review_reason' => trim($data['reason']),
                'reviewed_at' => $now,
                'reviewer_id' => $request->user()->id,
                'active_seller_id' => null,
                'updated_at' => $now,
            ]);
            if ($data['status'] === 'APPROVED') {
                $profile = $seller->sellerProfile()->lockForUpdate()->firstOrFail();
                $profile->forceFill(['shop_status' => 'CLOSED', 'selling_paused_at' => $now])->save();
            } else {
                $seller->sellerProfile()->update(['closure_requested_at' => null, 'shop_status' => 'OPEN']);
            }
            DB::table('seller_closure_request_histories')->insert([
                'closure_request_id' => $closure->id,
                'actor_id' => $request->user()->id,
                'action' => 'REVIEWED',
                'from_status' => 'PENDING',
                'to_status' => $data['status'],
                'reason' => trim($data['reason']),
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            return [
                'closure' => DB::table('seller_closure_requests')->where('id', $closure->id)->first(),
                'seller' => $seller,
            ];
        });

        $notifications->send($result['seller'], new ShopClosureStatusNotification(
            (int) $result['closure']->id,
            (string) $result['closure']->status,
            (string) $result['closure']->review_reason,
        ));

        return response()->json(['closure_request' => $result['closure']]);
    }
}
