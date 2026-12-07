<?php

namespace App\Http\Controllers\Api;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\OrderPaymentProof;
use App\Rules\ValidFarmgateImage;
use App\Services\ImageUploadService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

class OrderPaymentController extends Controller
{
    public function qr(Request $request, Order $order): StreamedResponse|Response
    {
        abort_unless(
            $request->user()?->role === Role::BUYER && $order->buyer_id === $request->user()->id,
            403,
        );
        abort_unless(in_array($order->payment_method, ['GCASH', 'QRPH'], true), 404);
        abort_unless(filled($order->payment_qr_path_snapshot), 404);

        $disk = Storage::disk('seller_private');
        abort_unless($disk->exists($order->payment_qr_path_snapshot), 404);

        return $disk->response(
            $order->payment_qr_path_snapshot,
            'seller-payment-qr.webp',
            ['Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff'],
            'inline',
        );
    }

    public function submitProof(Request $request, Order $order, ImageUploadService $images): JsonResponse
    {
        abort_unless(
            $request->user()?->role === Role::BUYER && $order->buyer_id === $request->user()->id,
            403,
        );
        $data = $request->validate([
            'proof' => ['required', 'file', 'image', 'mimes:jpeg,jpg,png,webp', 'max:10240', new ValidFarmgateImage],
        ]);
        abort_unless(in_array($order->payment_method, ['GCASH', 'QRPH'], true), 409, 'This order does not use seller QR payment.');
        abort_unless(filled($order->payment_qr_path_snapshot), 409, 'This order predates seller QR payments and must be handled through its existing payment record.');
        abort_unless(
            Storage::disk('seller_private')->exists($order->payment_qr_path_snapshot),
            409,
            'The seller payment QR is unavailable. Contact the seller before sending payment.',
        );

        $stored = $images->storeEvidence(
            $data['proof'],
            'order-payment-proofs/'.$order->id,
            'seller_private',
        );

        try {
            $proof = DB::transaction(function () use ($request, $order, $stored): OrderPaymentProof {
                $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);
                abort_unless($lockedOrder->buyer_id === $request->user()->id, 403);
                abort_unless($lockedOrder->payment_status === 'PENDING', 409, 'This order is not awaiting payment proof.');
                abort_unless(in_array($lockedOrder->status->value, ['PENDING_CONFIRMATION', 'CONFIRMED'], true), 409, 'Payment proof cannot be submitted for this order status.');
                abort_if(
                    $lockedOrder->paymentProofs()->where('status', 'PENDING')->exists(),
                    409,
                    'A payment proof is already waiting for seller review.',
                );

                $proof = $lockedOrder->paymentProofs()->create([
                    'buyer_id' => $lockedOrder->buyer_id,
                    'seller_id' => $lockedOrder->seller_id,
                    'image_path' => $stored['path'],
                    'image_sha256' => $stored['sha256'],
                    'image_mime_type' => $stored['mime_type'],
                    'status' => 'PENDING',
                    'submitted_at' => now(),
                ]);
                $lockedOrder->activities()->create([
                    'actor_id' => $request->user()->id,
                    'activity_key' => 'PAYMENT_PROOF_SUBMITTED',
                    'details' => 'The buyer submitted a seller QR payment proof for review.',
                ]);

                return $proof;
            });
        } catch (Throwable $exception) {
            $images->deleteEvidence($stored['path'], 'seller_private');
            throw $exception;
        }

        return response()->json([
            'message' => 'Payment proof submitted. The seller must verify the payment before the order can proceed.',
            'payment_proof' => $this->proofSummary($proof),
        ], 201);
    }

    public function proofFile(Request $request, Order $order, OrderPaymentProof $proof): StreamedResponse|Response
    {
        $this->authorizeOrderParticipant($request, $order);
        abort_unless($proof->order_id === $order->id, 404);
        abort_unless(Storage::disk('seller_private')->exists($proof->image_path), 404);

        return Storage::disk('seller_private')->response(
            $proof->image_path,
            'payment-proof.webp',
            ['Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff'],
            'inline',
        );
    }

    public function approveProof(Request $request, Order $order, OrderPaymentProof $proof): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER && $order->seller_id === $seller->id, 403);
        abort_unless($proof->order_id === $order->id, 404);
        $data = $request->validate(['funds_received_confirmed' => ['required', 'accepted']]);

        DB::transaction(function () use ($order, $proof, $seller): void {
            $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);
            $lockedProof = OrderPaymentProof::query()
                ->where('order_id', $lockedOrder->id)
                ->lockForUpdate()
                ->findOrFail($proof->id);
            abort_unless($lockedOrder->seller_id === $seller->id, 403);
            abort_unless($lockedProof->status === 'PENDING', 409, 'This payment proof has already been reviewed.');
            abort_unless($lockedOrder->payment_status === 'PENDING', 409, 'This order is not awaiting payment review.');
            abort_unless(
                in_array($lockedOrder->status->value, ['PENDING_CONFIRMATION', 'CONFIRMED'], true),
                409,
                'This order is no longer eligible for payment review.',
            );
            abort_unless(
                in_array($lockedOrder->payment_method, ['GCASH', 'QRPH'], true)
                    && filled($lockedOrder->payment_qr_path_snapshot),
                409,
                'This order is not eligible for seller QR payment review.',
            );
            $lockedProof->forceFill([
                'status' => 'APPROVED',
                'reviewed_by' => $seller->id,
                'reviewed_at' => now(),
            ])->save();
            $lockedOrder->forceFill([
                'payment_status' => 'PAID',
                'paid_at' => now(),
            ])->save();
            $lockedOrder->activities()->create([
                'actor_id' => $seller->id,
                'activity_key' => 'PAYMENT_PROOF_APPROVED',
                'details' => 'The seller confirmed receipt of the QR payment and approved the buyer proof.',
            ]);
        });

        return response()->json([
            'message' => 'Payment confirmed. The order can now proceed.',
            'order' => $this->orderWithLatestProof($order->fresh()),
        ]);
    }

    public function rejectProof(Request $request, Order $order, OrderPaymentProof $proof): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER && $order->seller_id === $seller->id, 403);
        abort_unless($proof->order_id === $order->id, 404);
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:8', 'max:500'],
        ]);

        DB::transaction(function () use ($order, $proof, $seller, $data): void {
            $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);
            $lockedProof = OrderPaymentProof::query()
                ->where('order_id', $lockedOrder->id)
                ->lockForUpdate()
                ->findOrFail($proof->id);
            abort_unless($lockedOrder->seller_id === $seller->id, 403);
            abort_unless($lockedProof->status === 'PENDING', 409, 'This payment proof has already been reviewed.');
            abort_unless($lockedOrder->payment_status === 'PENDING', 409, 'This order is not awaiting payment review.');
            abort_unless(
                in_array($lockedOrder->status->value, ['PENDING_CONFIRMATION', 'CONFIRMED'], true),
                409,
                'This order is no longer eligible for payment review.',
            );

            $lockedProof->forceFill([
                'status' => 'REJECTED',
                'reviewed_by' => $seller->id,
                'rejection_reason' => trim($data['reason']),
                'reviewed_at' => now(),
            ])->save();
            $lockedOrder->activities()->create([
                'actor_id' => $seller->id,
                'activity_key' => 'PAYMENT_PROOF_REJECTED',
                'details' => 'The seller rejected the QR payment proof: '.trim($data['reason']),
            ]);
        });

        return response()->json([
            'message' => 'Payment proof rejected. The buyer may submit corrected proof while the order remains payable.',
            'order' => $this->orderWithLatestProof($order->fresh()),
        ]);
    }

    private function authorizeOrderParticipant(Request $request, Order $order): void
    {
        $user = $request->user();
        abort_unless(
            ($user?->role === Role::BUYER && $order->buyer_id === $user->id)
                || ($user?->role === Role::SELLER && $order->seller_id === $user->id),
            403,
        );
    }

    private function proofSummary(OrderPaymentProof $proof): array
    {
        return [
            'id' => $proof->id,
            'status' => $proof->status,
            'submitted_at' => $proof->submitted_at?->toISOString(),
            'reviewed_at' => $proof->reviewed_at?->toISOString(),
            'rejection_reason' => $proof->rejection_reason,
            'image_url' => route('orders.payment-proof', ['order' => $proof->order_id, 'proof' => $proof->id]),
        ];
    }

    private function orderWithLatestProof(Order $order): Order
    {
        $proof = $order->latestPaymentProof;
        $order->setAttribute('payment_proof', $proof ? $this->proofSummary($proof) : null);

        return $order;
    }
}
