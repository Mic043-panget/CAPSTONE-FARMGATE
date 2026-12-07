<?php

namespace App\Http\Controllers\Api;

use App\Enums\OrderStatus;
use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\User;
use App\Notifications\OrderUpdateRequestedNotification;
use App\Rules\ValidFarmgateImage;
use App\Services\DirectOrderFulfillmentService;
use App\Services\OrderWorkflowService;
use App\Services\RiderAssignmentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

class OrderController extends Controller
{
    public function verify(string $reference): JsonResponse
    {
        $reference = strtoupper($reference);
        $order = Order::query()->where('order_reference', $reference)->first();

        if ($order === null) {
            $orderId = DB::table('order_reference_aliases')
                ->where('legacy_reference', $reference)
                ->value('order_id');
            $order = Order::query()->findOrFail($orderId);
        }

        return response()->json([
            'order' => [
                'order_reference' => $order->order_reference,
                'status' => $order->status->value,
                'created_at' => $order->created_at?->toISOString(),
            ],
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::BUYER, Role::SELLER], true), 403);

        $query = Order::query()->with(['items.listing', 'statusHistory', 'delivery.rider:id,name', 'fulfillment', 'sellerCashCollection', 'latestPaymentProof']);
        $query->where($user->role === Role::BUYER ? 'buyer_id' : 'seller_id', $user->id);
        if ($user->role === Role::BUYER) {
            $query->with(['seller:id,name', 'codCollection.remittance']);
        } else {
            $query->with('buyer:id,name');
        }
        $orders = $query->latest()->get();
        $orders->each(fn (Order $order) => $this->attachPaymentDetails($order, $user));

        if ($user->role === Role::BUYER) {
            $orders = $orders->map(function (Order $order): array {
                $order->setAttribute('cod_payment', $this->codPaymentSummary($order));
                $order->unsetRelation('codCollection');
                $rawStatus = (string) $order->getRawOriginal('status');
                $status = OrderStatus::tryFrom($rawStatus);
                $order->setAttribute('buyer_can_cancel', $status !== null && OrderWorkflowService::buyerCanCancel($status));
                if ($rawStatus === OrderStatus::FULFILLING->value) {
                    $order->setAttribute('buyer_cancellation_blocked_reason', 'This order is on the way and can no longer be cancelled.');
                }

                $deliveryStatus = $order->delivery?->getRawOriginal('status');
                $order->makeHidden('status');
                if ($order->delivery) {
                    $order->delivery->makeHidden('status');
                }
                $payload = $order->toArray();
                $payload['status'] = $rawStatus;
                if (isset($payload['delivery']) && $deliveryStatus !== null) {
                    $payload['delivery']['status'] = $deliveryStatus;
                }

                return $payload;
            });
        }

        return response()->json(['orders' => $orders]);
    }

    public function show(Request $request, Order $order): JsonResponse
    {
        $this->authorizeOrder($request, $order);

        $relations = [
            'items.listing.category',
            'items.listing.images' => fn ($query) => $query->orderBy('sort_order')->orderBy('id'),
            'seller:id,name',
            'seller.sellerProfile:user_id,business_name,phone,latitude,longitude,address',
            'statusHistory.actor:id,name',
            'activities',
            'latestPaymentProof',
            'delivery.rider:id,name',
            'delivery.statusHistory.actor:id,name',
            'fulfillment.handedOverBy:id,name',
            'fulfillment.proofRecordedBy:id,name',
            'fulfillment.buyerConfirmedBy:id,name',
            'fulfillment.cashCollection',
            'sellerCashCollection.recordedBy:id,name',
        ];
        if ($request->user()->role === Role::SELLER) {
            $relations[] = 'buyer:id,name';
        } else {
            $relations[] = 'codCollection.remittance';
        }

        $order->load($relations);
        $this->attachPaymentDetails($order, $request->user());
        $this->attachFulfillmentPermissions($order, $request->user());
        if ($request->user()->role === Role::BUYER) {
            $order->setAttribute('cod_payment', $this->codPaymentSummary($order));
            $order->unsetRelation('codCollection');
        }

        return response()->json(['order' => $order]);
    }

    public function startSellerDelivery(Request $request, Order $order, DirectOrderFulfillmentService $fulfillment): JsonResponse
    {
        $this->authorizeOrder($request, $order);
        $updated = $fulfillment->startSellerDelivery($order, $request->user());
        $updated->load(['fulfillment.handedOverBy:id,name', 'sellerCashCollection']);
        $this->attachFulfillmentPermissions($updated, $request->user());

        return response()->json(['message' => 'Seller delivery started.', 'order' => $updated]);
    }

    public function handOverPickup(Request $request, Order $order, DirectOrderFulfillmentService $fulfillment): JsonResponse
    {
        $this->authorizeOrder($request, $order);
        $data = $request->validate(['payment_received' => ['required', 'boolean']]);
        $updated = $fulfillment->handOverPickup($order, $request->user(), (bool) $data['payment_received']);
        $updated->load(['fulfillment.handedOverBy:id,name', 'sellerCashCollection']);
        $this->attachFulfillmentPermissions($updated, $request->user());

        return response()->json(['message' => 'Pickup handover recorded.', 'order' => $updated]);
    }

    public function submitSellerDeliveryProof(Request $request, Order $order, DirectOrderFulfillmentService $fulfillment): JsonResponse
    {
        $this->authorizeOrder($request, $order);
        $data = $request->validate([
            'photo' => ['required', 'file', 'image', 'mimes:jpeg,jpg,png,webp', 'max:10240', new ValidFarmgateImage],
            'recipient_name' => ['required', 'string', 'min:2', 'max:160'],
            'captured_at' => ['required', 'date', 'before_or_equal:now'],
            'notes' => ['nullable', 'string', 'max:500'],
            'payment_received' => ['required', 'boolean'],
            'livestock_delivered' => ['accepted'],
        ]);
        $updated = $fulfillment->submitSellerDeliveryProof(
            $order,
            $request->user(),
            $request->file('photo'),
            $data,
            (bool) $data['payment_received'],
            $request->boolean('livestock_delivered'),
        );
        $updated->load(['fulfillment.handedOverBy:id,name', 'fulfillment.proofRecordedBy:id,name', 'sellerCashCollection']);
        $this->attachFulfillmentPermissions($updated, $request->user());

        return response()->json(['message' => 'Delivery evidence submitted.', 'order' => $updated]);
    }

    public function confirmBuyerReceipt(Request $request, Order $order, DirectOrderFulfillmentService $fulfillment): JsonResponse
    {
        $this->authorizeOrder($request, $order);
        $updated = $fulfillment->confirmBuyerReceipt($order, $request->user());
        $updated->load(['fulfillment.buyerConfirmedBy:id,name', 'sellerCashCollection', 'statusHistory.actor:id,name']);
        $this->attachFulfillmentPermissions($updated, $request->user());

        return response()->json(['message' => 'Receipt confirmed.', 'order' => $updated]);
    }

    public function fulfillmentProof(Request $request, Order $order): StreamedResponse|Response
    {
        $user = $request->user();
        abort_unless($user && (
            $user->role === Role::ADMIN
            || $user->role === Role::BUYER && $order->buyer_id === $user->id
            || $user->role === Role::SELLER && $order->seller_id === $user->id
        ), 403);
        abort_unless($order->delivery_method === 'SELLER_DELIVERY', 404);
        $fulfillment = $order->fulfillment;
        abort_unless($fulfillment?->delivery_proof_path, 404);
        $disk = Storage::disk('delivery_proofs');
        abort_unless($disk->exists($fulfillment->delivery_proof_path), 404);

        return $disk->response(
            $fulfillment->delivery_proof_path,
            'seller-delivery-proof.webp',
            [
                'Cache-Control' => 'private, no-store',
                'X-Content-Type-Options' => 'nosniff',
            ],
            'inline',
        );
    }

    public function chatContext(Request $request, Order $order): JsonResponse
    {
        $this->authorizeOrder($request, $order);
        $order->load(['items.listing.images' => fn ($query) => $query->orderBy('sort_order')->orderBy('id')]);

        return response()->json([
            'order' => [
                'order_reference' => $order->order_reference,
                'items' => $order->items->map(fn ($item): array => [
                    'quantity' => $item->quantity,
                    'listing' => $item->listing === null ? null : [
                        'name' => $item->listing->name,
                        'image_url' => $item->listing->images->first()?->url,
                    ],
                ])->values(),
            ],
        ]);
    }

    public function requestUpdate(Request $request, Order $order): JsonResponse
    {
        abort_unless($request->user()->role === Role::BUYER, 403);
        $this->authorizeOrder($request, $order);

        $seller = User::query()->findOrFail($order->seller_id);
        $key = 'order-update-request:'.$request->user()->id.':'.$order->id;
        $sent = RateLimiter::attempt($key, 1, function () use ($seller, $order, $request): bool {
            $seller->notify(new OrderUpdateRequestedNotification($order->id, $request->user()->name, $order->order_reference));

            return true;
        }, 900);

        abort_if($sent === false, 429, 'You recently requested an update for this order. Please wait before requesting again.');

        return response()->json(['message' => 'The seller has been asked to send you an order update.']);
    }

    public function updateStatus(Request $request, Order $order, OrderWorkflowService $workflow, RiderAssignmentService $assignment): JsonResponse
    {
        $this->authorizeOrder($request, $order);
        $data = $request->validate([
            'status' => ['required', 'string'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);
        $status = OrderStatus::tryFrom($data['status']);
        abort_if($status === null, 422, 'The selected status is invalid.');
        abort_if(
            $request->user()->role === Role::SELLER
                && $status === OrderStatus::REJECTED
                && blank($data['reason'] ?? null),
            422,
            'A reason is required when rejecting an order.',
        );

        $updated = $workflow->transition($order, $request->user(), $status, $data['reason'] ?? null);
        $delivery = null;
        $assignmentWarning = null;
        if ($request->user()->role === Role::SELLER
            && $status === OrderStatus::READY_FOR_PICKUP
            && $updated->delivery_method === 'STANDARD_DELIVERY') {
            try {
                $delivery = $assignment->assignForOrder($updated);
            } catch (Throwable $exception) {
                Log::error('Automatic rider assignment failed after seller acceptance.', [
                    'order_id' => $updated->id,
                    'seller_id' => $request->user()->id,
                    'exception' => $exception,
                ]);
                $delivery = $updated->delivery()->with('rider:id,name', 'offers.rider:id,name')->first();
                $assignmentWarning = 'The order was accepted, but rider assignment could not be completed. Retry assignment from the order details.';
                try {
                    $assignment->notifyAssignmentFailure($updated, $assignmentWarning);
                } catch (Throwable $notificationException) {
                    Log::error('Seller could not be notified about a rider assignment failure.', [
                        'order_id' => $updated->id,
                        'seller_id' => $request->user()->id,
                        'exception' => $notificationException,
                    ]);
                }
            }
        }

        return response()->json([
            'message' => 'Order status updated.',
            'order' => $updated,
            'delivery' => $delivery?->load('rider:id,name', 'offers.rider:id,name'),
            'rider_assignment_warning' => $assignmentWarning,
        ]);
    }

    private function authorizeOrder(Request $request, Order $order): void
    {
        $user = $request->user();
        abort_unless(
            ($user->role === Role::BUYER && $order->buyer_id === $user->id)
                || ($user->role === Role::SELLER && $order->seller_id === $user->id),
            403,
        );
    }

    private function attachPaymentDetails(Order $order, User $viewer): void
    {
        $proof = $order->latestPaymentProof;
        $order->setAttribute('payment_proof', $proof ? [
            'id' => $proof->id,
            'status' => $proof->status,
            'submitted_at' => $proof->submitted_at?->toISOString(),
            'reviewed_at' => $proof->reviewed_at?->toISOString(),
            'rejection_reason' => $proof->rejection_reason,
            'image_url' => route('orders.payment-proof', ['order' => $order->id, 'proof' => $proof->id]),
        ] : null);
        if ($viewer->role === Role::BUYER && filled($order->payment_qr_path_snapshot)) {
            $order->setAttribute('payment_qr_url', route('orders.payment-qr', ['order' => $order->id]));
        }
        $order->unsetRelation('latestPaymentProof');
    }

    private function attachFulfillmentPermissions(Order $order, User $user): void
    {
        $fulfillment = $order->fulfillment;
        if (! $fulfillment) {
            return;
        }

        $hasOpenComplaint = $order->complaints()
            ->where('case_type', 'COMPLAINT')
            ->whereNotIn('status', ['RESOLVED', 'REJECTED'])
            ->exists();
        $awaitingBuyerConfirmation = $fulfillment->status === 'AWAITING_BUYER_CONFIRMATION'
            && $fulfillment->handed_over_at !== null;
        $fulfillment->setAttribute('proof_url', $fulfillment->delivery_proof_path
            ? url('/api/orders/'.$order->id.'/fulfillment-proof')
            : null);
        $fulfillment->setAttribute('proof_mime_type', $fulfillment->delivery_proof_mime_type);
        $fulfillment->setAttribute('has_open_complaint', $hasOpenComplaint);
        $fulfillment->setAttribute(
            'seller_can_start_delivery',
            $user->role === Role::SELLER
                && $order->seller_id === $user->id
                && $order->delivery_method === 'SELLER_DELIVERY'
                && $order->status === OrderStatus::READY_FOR_PICKUP
                && $fulfillment->status === 'READY',
        );
        $fulfillment->setAttribute(
            'seller_can_handover_pickup',
            $user->role === Role::SELLER
                && $order->seller_id === $user->id
                && $order->delivery_method === 'SELF_PICKUP'
                && $order->status === OrderStatus::READY_FOR_PICKUP
                && $fulfillment->status === 'READY',
        );
        $fulfillment->setAttribute(
            'seller_can_submit_delivery_proof',
            $user->role === Role::SELLER
                && $order->seller_id === $user->id
                && $order->delivery_method === 'SELLER_DELIVERY'
                && $order->status === OrderStatus::FULFILLING
                && $fulfillment->status === 'OUT_FOR_DELIVERY',
        );
        $fulfillment->setAttribute(
            'buyer_can_confirm_receipt',
            $user->role === Role::BUYER
                && $order->buyer_id === $user->id
                && in_array($order->delivery_method, ['SELF_PICKUP', 'SELLER_DELIVERY'], true)
                && $order->status === OrderStatus::FULFILLING
                && $order->payment_status === 'PAID'
                && $awaitingBuyerConfirmation
                && ($order->delivery_method !== 'SELLER_DELIVERY' || $fulfillment->delivery_proof_path !== null)
                && ! $hasOpenComplaint,
        );
        $fulfillment->setAttribute(
            'buyer_can_report_issue',
            $user->role === Role::BUYER
                && $order->buyer_id === $user->id
                && in_array($order->delivery_method, ['SELF_PICKUP', 'SELLER_DELIVERY'], true)
                && $order->status === OrderStatus::FULFILLING
                && $awaitingBuyerConfirmation
                && ! $hasOpenComplaint,
        );
        $fulfillment->makeHidden(['delivery_proof_path', 'delivery_proof_sha256', 'delivery_proof_mime_type']);
    }

    /**
     * @return array{amount_due: string, status: string, collection_status: string|null, remittance_status: string|null}|null
     */
    private function codPaymentSummary(Order $order): ?array
    {
        if ($order->payment_method !== 'COD') {
            return null;
        }

        $collection = $order->codCollection;
        $remittance = $collection?->remittance;

        return [
            'amount_due' => (string) $order->total_amount,
            'status' => $order->payment_status === 'PAID'
                ? 'PAID'
                : ($collection ? 'AWAITING_CONFIRMATION' : 'UNPAID'),
            'collection_status' => $collection?->status,
            'remittance_status' => $remittance?->status,
        ];
    }
}
