<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\Role;
use App\Models\Order;
use App\Models\OrderFulfillment;
use App\Models\OrderStatusHistory;
use App\Models\SellerCashCollection;
use App\Models\User;
use App\Notifications\OrderStatusChangedNotification;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class DirectOrderFulfillmentService
{
    public function __construct(private readonly ImageUploadService $images) {}

    public function startSellerDelivery(Order $order, User $seller): Order
    {
        return DB::transaction(function () use ($order, $seller): Order {
            $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);
            $fulfillment = $this->lockFulfillment($lockedOrder, $seller, 'SELLER_DELIVERY');
            abort_unless($lockedOrder->status === OrderStatus::READY_FOR_PICKUP, 409, 'The order must be ready before seller delivery can start.');
            abort_unless($fulfillment->status === 'READY', 409, 'Seller delivery has already started or the order is not ready.');
            $this->assertOnlinePaymentReady($lockedOrder);

            $fulfillment->forceFill([
                'status' => 'OUT_FOR_DELIVERY',
                'seller_delivery_started_at' => now(),
            ])->save();
            $this->changeOrderStatus($lockedOrder, $seller, OrderStatus::FULFILLING, 'Seller delivery started.');
            $this->activity($lockedOrder, $seller, 'SELLER_DELIVERY_STARTED', 'The seller began delivery.');
            $this->notifyAfterCommit($lockedOrder, OrderStatus::FULFILLING, 'The seller has started delivery.');

            return $lockedOrder->load(['fulfillment', 'sellerCashCollection']);
        });
    }

    public function handOverPickup(Order $order, User $seller, bool $paymentReceived): Order
    {
        return DB::transaction(function () use ($order, $seller, $paymentReceived): Order {
            $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);
            $fulfillment = $this->lockFulfillment($lockedOrder, $seller, 'SELF_PICKUP');
            abort_unless($lockedOrder->status === OrderStatus::READY_FOR_PICKUP, 409, 'The order must be ready before pickup can be handed over.');
            abort_unless($fulfillment->status === 'READY', 409, 'This pickup has already been handed over or is not ready.');
            $this->recordSellerCashIfNeeded($lockedOrder, $fulfillment, $seller, $paymentReceived);

            $now = now();
            $fulfillment->forceFill([
                'status' => 'AWAITING_BUYER_CONFIRMATION',
                'handed_over_at' => $now,
                'handed_over_by' => $seller->id,
                'recipient_name' => $lockedOrder->shipping_address['recipient_name'] ?? $lockedOrder->buyer?->name,
            ])->save();
            $this->changeOrderStatus($lockedOrder, $seller, OrderStatus::FULFILLING, 'Seller confirmed the in-person pickup handover.');
            $this->activity(
                $lockedOrder,
                $seller,
                'SELLER_PICKUP_HANDED_OVER',
                $lockedOrder->payment_method === 'COD'
                    ? 'The seller recorded cash received and confirmed the pickup handover.'
                    : 'The seller confirmed the pickup handover.',
            );
            $this->notifyAfterCommit($lockedOrder, OrderStatus::FULFILLING, 'The seller confirmed pickup. Review your order and confirm receipt.');

            return $lockedOrder->load(['fulfillment', 'sellerCashCollection']);
        });
    }

    /**
     * @param  array{recipient_name: string, captured_at: string, notes?: string|null}  $data
     */
    public function submitSellerDeliveryProof(
        Order $order,
        User $seller,
        UploadedFile $photo,
        array $data,
        bool $paymentReceived,
        bool $livestockDelivered,
    ): Order {
        abort_unless($livestockDelivered, 422, 'Confirm the livestock was handed to the buyer before submitting proof.');
        $stored = $this->images->storeEvidence($photo, 'seller-delivery', 'delivery_proofs');

        try {
            return DB::transaction(function () use ($order, $seller, $stored, $data, $paymentReceived): Order {
                $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);
                $fulfillment = $this->lockFulfillment($lockedOrder, $seller, 'SELLER_DELIVERY');
                abort_unless($lockedOrder->status === OrderStatus::FULFILLING, 409, 'Seller delivery must be in progress before proof can be submitted.');
                abort_unless($fulfillment->status === 'OUT_FOR_DELIVERY', 409, 'Delivery proof has already been submitted or delivery has not started.');
                abort_if($fulfillment->delivery_proof_path !== null, 409, 'Delivery proof has already been submitted.');
                $this->recordSellerCashIfNeeded($lockedOrder, $fulfillment, $seller, $paymentReceived);

                $fulfillment->forceFill([
                    'status' => 'AWAITING_BUYER_CONFIRMATION',
                    'handed_over_at' => now(),
                    'handed_over_by' => $seller->id,
                    'recipient_name' => trim($data['recipient_name']),
                    'delivery_proof_path' => $stored['path'],
                    'delivery_proof_sha256' => $stored['sha256'],
                    'delivery_proof_mime_type' => $stored['mime_type'],
                    'proof_captured_at' => Carbon::parse($data['captured_at']),
                    'proof_recorded_at' => now(),
                    'proof_recorded_by' => $seller->id,
                    'delivery_notes' => filled($data['notes'] ?? null) ? trim($data['notes']) : null,
                ])->save();
                $this->activity(
                    $lockedOrder,
                    $seller,
                    'SELLER_DELIVERY_PROOF_SUBMITTED',
                    $lockedOrder->payment_method === 'COD'
                        ? 'The seller submitted delivery evidence and recorded cash received.'
                        : 'The seller submitted delivery evidence.',
                );
                $this->notifyAfterCommit($lockedOrder, OrderStatus::FULFILLING, 'The seller marked your order delivered. Review the evidence and confirm receipt.');

                return $lockedOrder->load(['fulfillment', 'sellerCashCollection']);
            });
        } catch (\Throwable $exception) {
            if (! OrderFulfillment::query()->where('delivery_proof_path', $stored['path'])->exists()) {
                $this->images->deleteEvidence($stored['path'], 'delivery_proofs');
            }
            throw $exception;
        }
    }

    public function confirmBuyerReceipt(Order $order, User $buyer): Order
    {
        return DB::transaction(function () use ($order, $buyer): Order {
            $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);
            abort_unless($buyer->role === Role::BUYER && $lockedOrder->buyer_id === $buyer->id, 403);
            abort_unless(in_array($lockedOrder->delivery_method, ['SELF_PICKUP', 'SELLER_DELIVERY'], true), 422, 'Buyer receipt confirmation is only used for direct fulfillment.');
            abort_unless($lockedOrder->status === OrderStatus::FULFILLING, 409, 'Only a handed-over direct order can be confirmed.');
            abort_unless($lockedOrder->payment_status === 'PAID', 409, 'Payment must be recorded before receipt can be confirmed.');

            $fulfillment = OrderFulfillment::query()->where('order_id', $lockedOrder->id)->lockForUpdate()->firstOrFail();
            abort_unless(
                $fulfillment->status === 'AWAITING_BUYER_CONFIRMATION'
                    && $fulfillment->handed_over_at !== null,
                409,
                'The seller must confirm handover before you can confirm receipt.',
            );
            if ($lockedOrder->delivery_method === 'SELLER_DELIVERY') {
                abort_unless(
                    $fulfillment->delivery_proof_path !== null
                        && $fulfillment->delivery_proof_sha256 !== null
                        && $fulfillment->delivery_proof_mime_type !== null,
                    409,
                    'Seller delivery proof must be available before receipt can be confirmed.',
                );
            }
            abort_if(
                $lockedOrder->complaints()
                    ->where('case_type', 'COMPLAINT')
                    ->whereNotIn('status', ['RESOLVED', 'REJECTED'])
                    ->exists(),
                409,
                'Resolve the open order issue before confirming receipt.',
            );

            $fulfillment->forceFill([
                'status' => 'CONFIRMED',
                'buyer_confirmed_at' => now(),
                'buyer_confirmed_by' => $buyer->id,
            ])->save();
            $this->changeOrderStatus($lockedOrder, $buyer, OrderStatus::COMPLETED, 'Buyer confirmed receipt of the direct order.');
            $this->activity($lockedOrder, $buyer, 'BUYER_RECEIPT_CONFIRMED', 'The buyer confirmed receipt.');
            $this->notifyAfterCommit($lockedOrder, OrderStatus::COMPLETED, 'The buyer confirmed receipt of the order.');

            return $lockedOrder->load(['fulfillment', 'sellerCashCollection', 'statusHistory']);
        });
    }

    private function lockFulfillment(Order $order, User $seller, string $method): OrderFulfillment
    {
        abort_unless($seller->role === Role::SELLER && $order->seller_id === $seller->id, 403);
        abort_unless($order->delivery_method === $method, 422, 'This action does not match the order fulfillment method.');

        $fulfillment = OrderFulfillment::query()->where('order_id', $order->id)->lockForUpdate()->firstOrFail();
        abort_unless($fulfillment->delivery_method === $method, 409, 'Stored fulfillment details do not match the order.');

        return $fulfillment;
    }

    private function assertOnlinePaymentReady(Order $order): void
    {
        abort_unless(
            $order->payment_method === 'COD' || $order->payment_status === 'PAID',
            409,
            'The seller must confirm receipt of this QR payment before the order can proceed.',
        );
    }

    private function recordSellerCashIfNeeded(Order $order, OrderFulfillment $fulfillment, User $seller, bool $paymentReceived): void
    {
        $this->assertOnlinePaymentReady($order);
        if ($order->payment_method !== 'COD') {
            return;
        }

        abort_unless($order->payment_status === 'UNPAID', 409, 'COD payment is already recorded or is in another state.');
        abort_unless($paymentReceived, 422, 'Confirm that the buyer paid cash to the seller before recording handover.');
        $amountCents = (int) round((float) $order->total_amount * 100);
        abort_unless($amountCents > 0, 409, 'The order total is unavailable for cash collection.');

        SellerCashCollection::query()->create([
            'order_id' => $order->id,
            'seller_id' => $seller->id,
            'recorded_by' => $seller->id,
            'delivery_method' => $fulfillment->delivery_method,
            'amount_cents' => $amountCents,
            'reference' => 'FGC-'.Str::upper(Str::random(20)),
            'collected_at' => now(),
            'settlement_status' => 'DIRECT_SELLER_COLLECTION_REQUIRES_REVIEW',
        ]);
        $order->forceFill(['payment_status' => 'PAID', 'paid_at' => now()])->save();
    }

    private function changeOrderStatus(Order $order, User $actor, OrderStatus $nextStatus, string $reason): void
    {
        $fromStatus = $order->status;
        $order->forceFill(['status' => $nextStatus])->save();
        OrderStatusHistory::query()->create([
            'order_id' => $order->id,
            'from_status' => $fromStatus,
            'to_status' => $nextStatus,
            'changed_by' => $actor->id,
            'reason' => $reason,
        ]);
    }

    private function activity(Order $order, User $actor, string $key, string $details): void
    {
        $order->activities()->create([
            'actor_id' => $actor->id,
            'activity_key' => $key,
            'details' => $details,
        ]);
    }

    private function notifyAfterCommit(Order $order, OrderStatus $status, string $reason): void
    {
        DB::afterCommit(function () use ($order, $status, $reason): void {
            foreach ([$order->buyer, $order->seller] as $recipient) {
                if ($recipient) {
                    $recipient->notify(new OrderStatusChangedNotification(
                        $order->id,
                        $status,
                        $order->order_reference,
                        $reason,
                    ));
                }
            }
        });
    }
}
