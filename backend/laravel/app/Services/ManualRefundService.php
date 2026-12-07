<?php

namespace App\Services;

use App\Enums\ComplaintStatus;
use App\Models\Complaint;
use App\Models\Order;
use Illuminate\Support\Facades\DB;

class ManualRefundService
{
    public function __construct(private readonly OrderCaseWorkflowService $workflow) {}

    public function approve(Complaint $case, int $adminId, float $amount): Complaint
    {
        $updated = DB::transaction(function () use ($case, $adminId, $amount): Complaint {
            $lockedOrder = Order::query()->lockForUpdate()->findOrFail($case->order_id);
            $lockedCase = Complaint::query()->lockForUpdate()->findOrFail($case->id);
            abort_unless($lockedCase->case_type === 'RETURN_REFUND' && $lockedCase->refund_status === 'REQUESTED', 409, 'This refund request has already been processed.');
            abort_unless($lockedOrder->payment_status === 'PAID', 422, 'Only a confirmed paid order can be refunded.');
            abort_if($amount < 1 || $amount > (float) $lockedOrder->total_amount, 422, 'The approved amount must be between PHP 1.00 and this order total.');

            $reservedAmount = (float) Complaint::query()
                ->where('order_id', $lockedOrder->id)
                ->whereIn('refund_status', [
                    'AWAITING_RETURN',
                    'PROCESSING',
                    'PENDING_PROVIDER',
                    'PAID',
                    'MANUAL_ACTION_REQUIRED',
                    'ACTION_REQUIRED',
                ])
                ->where('id', '!=', $lockedCase->id)
                ->sum('approved_refund_amount');
            abort_if(
                round($reservedAmount + $amount, 2) > round((float) $lockedOrder->total_amount, 2),
                422,
                'The approved refunds exceed the amount paid for this order.',
            );

            $from = $lockedCase->status->value;
            $lockedCase->forceFill([
                'approved_by' => $adminId,
                'approved_refund_amount' => number_format($amount, 2, '.', ''),
                'refund_approved_at' => now(),
                'refund_status' => $lockedCase->return_method === 'RETURN_AND_REFUND'
                    ? 'AWAITING_RETURN'
                    : 'MANUAL_ACTION_REQUIRED',
                'status' => ComplaintStatus::UNDER_REVIEW,
                'refund_error' => null,
            ])->save();
            $lockedCase->statusHistory()->create([
                'changed_by' => $adminId,
                'from_status' => $from,
                'to_status' => ComplaintStatus::UNDER_REVIEW->value,
                'reason' => 'Admin approved the refund for manual external processing.',
            ]);
            $this->workflow->activity(
                $lockedCase,
                $adminId,
                'REFUND_APPROVED',
                'Admin approved a PHP '.number_format($amount, 2).' refund for manual external processing.',
            );

            return $lockedCase;
        });

        $this->workflow->notifyParticipants(
            $updated,
            $updated->refund_status === 'AWAITING_RETURN'
                ? 'Admin approved the return/refund request. The manual refund will follow after the return is received.'
                : 'Admin approved the refund. An authorized admin must record it after the external transfer is completed.',
        );

        return $updated->fresh();
    }

    public function markReturnReceived(Complaint $case, int $adminId): Complaint
    {
        $updated = DB::transaction(function () use ($case, $adminId): Complaint {
            $locked = Complaint::query()->lockForUpdate()->findOrFail($case->id);
            abort_unless($locked->case_type === 'RETURN_REFUND' && $locked->return_method === 'RETURN_AND_REFUND', 422, 'This case does not require a physical return.');
            abort_unless($locked->refund_status === 'AWAITING_RETURN', 409, 'The case is not waiting for a return to be received.');
            $locked->forceFill([
                'return_received_at' => now(),
                'refund_status' => 'MANUAL_ACTION_REQUIRED',
            ])->save();
            $this->workflow->activity($locked, $adminId, 'RETURN_RECEIVED', 'Admin confirmed receipt of the returned livestock.');

            return $locked;
        });
        $this->workflow->notifyParticipants($updated, 'The returned livestock was received. An authorized admin must record the refund after the external transfer is completed.');

        return $updated->fresh();
    }

    public function recordManualRefund(Complaint $case, int $adminId, string $reference, ?string $evidencePath): Complaint
    {
        $updated = DB::transaction(function () use ($case, $adminId, $reference, $evidencePath): Complaint {
            $locked = Complaint::query()->lockForUpdate()->findOrFail($case->id);
            abort_unless($locked->case_type === 'RETURN_REFUND', 422, 'Only a return/refund case can record a refund.');
            abort_unless($locked->refund_status === 'MANUAL_ACTION_REQUIRED', 409, 'This case is not waiting for a manual refund.');
            abort_if(
                $locked->return_method === 'RETURN_AND_REFUND' && $locked->return_received_at === null,
                409,
                'Confirm the physical return before recording the refund.',
            );
            $from = $locked->status->value;
            $locked->forceFill([
                'payout_reference' => $reference,
                'payout_evidence_path' => $evidencePath,
                'refund_status' => 'PAID',
                'refund_completed_at' => now(),
                'status' => ComplaintStatus::RESOLVED,
                'resolved_by' => $adminId,
                'resolved_at' => now(),
                'resolution_reason' => 'Manual external refund recorded by admin.',
            ])->save();
            $locked->statusHistory()->create([
                'changed_by' => $adminId,
                'from_status' => $from,
                'to_status' => ComplaintStatus::RESOLVED->value,
                'reason' => 'Manual external refund recorded; reference '.$reference,
            ]);
            $this->workflow->activity(
                $locked,
                $adminId,
                'MANUAL_REFUND_RECORDED',
                'Admin recorded a manual external refund. Reference: '.$reference,
            );

            return $locked;
        });
        $this->workflow->notifyParticipants($updated, 'The manual external refund was recorded as paid.');

        return $updated->fresh();
    }
}
