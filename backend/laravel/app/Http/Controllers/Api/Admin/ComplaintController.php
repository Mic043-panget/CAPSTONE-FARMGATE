<?php

namespace App\Http\Controllers\Api\Admin;

use App\Enums\ComplaintStatus;
use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Complaint;
use App\Models\Order;
use App\Services\ManualRefundService;
use App\Services\OrderCaseWorkflowService;
use App\Rules\ValidFarmgateImage;
use App\Services\ImageUploadService;
use App\Support\FarmgateImage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ComplaintController extends Controller
{
    public function index(Request $request, OrderCaseWorkflowService $workflow): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);

        $query = Complaint::query()->with([
            'order:id,order_reference,status,total_amount,delivery_fee,payment_method,payment_status',
            'order.items:id,order_id,listing_id,quantity,total_amount',
            'order.items.listing:id,name',
            'opener:id,name,email',
            'respondent:id,name,email',
            'statusHistory.actor:id,name',
            'messages.sender:id,name,role',
            'media',
        ]);
        if ($request->filled('search')) {
            $searchText = trim((string) $request->input('search'));
            $search = '%'.$searchText.'%';
            $query->where(function ($builder) use ($search, $searchText): void {
                $builder->where('reason', 'like', $search)
                    ->orWhere('case_reference', 'like', $search)
                    ->orWhere('description', 'like', $search)
                    ->orWhere('status', 'like', $search)
                    ->orWhereHas('order', fn ($order) => $order->where('order_reference', 'like', $search))
                    ->orWhereHas('opener', fn ($opener) => $opener->where('name', 'like', $search)->orWhere('email', 'like', $search))
                    ->orWhereHas('respondent', fn ($respondent) => $respondent->where('name', 'like', $search)->orWhere('email', 'like', $search));
                if (ctype_digit($searchText)) {
                    $builder->orWhereKey((int) $searchText);
                }
            });
        }
        if ($request->filled('status')) {
            $query->where('status', $request->input('status'));
        }
        if ($request->filled('case_type')) {
            $query->where('case_type', $request->input('case_type'));
        }
        if ($request->filled('case_id')) {
            $data = $request->validate(['case_id' => ['integer', 'min:1']]);
            $query->whereKey($data['case_id']);
        }

        if ($request->boolean('summary')) {
            $statuses = array_fill_keys(
                array_map(fn (ComplaintStatus $status): string => $status->value, ComplaintStatus::cases()),
                0,
            );
            $counts = (clone $query)->toBase()
                ->select('status')
                ->selectRaw('COUNT(*) as aggregate_count')
                ->groupBy('status')
                ->get();
            foreach ($counts as $row) {
                $statuses[(string) $row->status] = (int) $row->aggregate_count;
            }

            return response()->json(['case_counts' => [
                'total' => array_sum($statuses),
                'statuses' => $statuses,
            ]]);
        }

        $sort = $request->validate(['sort' => ['nullable', 'in:newest,oldest']])['sort'] ?? 'newest';
        $direction = $sort === 'oldest' ? 'asc' : 'desc';
        $cases = $query->orderBy('created_at', $direction)->orderBy('id', $direction)->paginate(15)->withQueryString();
        $cases->getCollection()->each(function (Complaint $case) use ($workflow): void {
            $case->setAttribute('evidence_media', $workflow->mediaPayload($case->media));
            $workflow->attachPayoutEvidenceUrl($case);
            foreach ($case->messages as $message) {
                $message->setAttribute('media_files', $workflow->mediaPayload($message->media));
                $message->makeHidden('media');
            }
            $case->makeHidden(['media', 'evidence']);
        });

        return response()->json(['complaints' => $cases]);
    }

    public function update(Request $request, Complaint $complaint, OrderCaseWorkflowService $workflow): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        $data = $request->validate([
            'status' => ['required', 'string', 'in:OPEN,UNDER_REVIEW,RESOLVED,REJECTED'],
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
        ]);
        $status = ComplaintStatus::from($data['status']);

        $updated = DB::transaction(function () use ($complaint, $request, $status, $data, $workflow): Complaint {
            $locked = Complaint::query()->lockForUpdate()->findOrFail($complaint->id);
            abort_if($locked->status === $status, 422, 'The case already has this status.');
            if ($locked->case_type === 'RETURN_REFUND') {
                abort_if($status === ComplaintStatus::RESOLVED && $locked->refund_status !== 'PAID', 409, 'A return/refund case can only be resolved after payment is confirmed.');
                abort_if($status === ComplaintStatus::REJECTED && ! in_array($locked->refund_status, ['REQUESTED', 'NOT_APPLICABLE', 'FAILED'], true), 409, 'An approved or submitted refund cannot be rejected from the case status control.');
            }

            $from = $locked->status->value;
            $locked->update([
                'status' => $status,
                'refund_status' => $status === ComplaintStatus::REJECTED && $locked->case_type === 'RETURN_REFUND' ? 'REJECTED' : $locked->refund_status,
                'resolution_reason' => in_array($status, [ComplaintStatus::RESOLVED, ComplaintStatus::REJECTED], true) ? $data['reason'] : $locked->resolution_reason,
                'resolved_by' => in_array($status, [ComplaintStatus::RESOLVED, ComplaintStatus::REJECTED], true) ? $request->user()->id : null,
                'resolved_at' => in_array($status, [ComplaintStatus::RESOLVED, ComplaintStatus::REJECTED], true) ? now() : null,
            ]);
            $locked->statusHistory()->create(['changed_by' => $request->user()->id, 'from_status' => $from, 'to_status' => $status->value, 'reason' => $data['reason']]);
            $workflow->activity($locked, $request->user()->id, 'CASE_STATUS_CHANGED', 'Admin changed case '.$locked->case_reference.' to '.$status->value.': '.$data['reason']);

            return $locked->fresh(['statusHistory', 'order']);
        });
        $workflow->notifyParticipants($updated, 'Case '.$updated->case_reference.' was updated to '.$status->value.'.');

        return response()->json(['complaint' => $updated]);
    }

    public function approveRefund(Request $request, Complaint $complaint, ManualRefundService $refunds): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        $data = $request->validate(['amount' => ['required', 'numeric', 'gt:0', 'max:9999999999']]);
        $updated = $refunds->approve($complaint, $request->user()->id, (float) $data['amount']);

        return response()->json(['complaint' => $updated]);
    }

    public function markReturnReceived(Request $request, Complaint $complaint, ManualRefundService $refunds): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);

        return response()->json(['complaint' => $refunds->markReturnReceived($complaint, $request->user()->id)]);
    }

    public function recordManualRefund(Request $request, Complaint $complaint, ManualRefundService $refunds): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);
        $data = $request->validate([
            'payout_reference' => ['nullable', 'string', 'max:255', 'required_without:evidence'],
            'evidence' => ['nullable', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:10240', 'required_without:payout_reference', new ValidFarmgateImage(['application/pdf'])],
        ]);

        $path = null;
        if ($request->hasFile('evidence')) {
            $file = $request->file('evidence');
            if (FarmgateImage::isImage($file)) {
                $stored = app(ImageUploadService::class)->storeEvidence($file, "cases/{$complaint->id}/payouts", 'case_media');
                $path = $stored['path'];
            } else {
                $path = $file->store("cases/{$complaint->id}/payouts", 'case_media');
                if (! is_string($path) || $path === '') {
                    abort(503, 'COD payout evidence could not be saved. Please retry.');
                }
            }
        }

        try {
            $updated = $refunds->recordManualRefund($complaint, $request->user()->id, (string) ($data['payout_reference'] ?? 'Evidence attached'), $path);
        } catch (\Throwable $exception) {
            if ($path !== null) {
                app(ImageUploadService::class)->deleteEvidence($path, 'case_media');
            }
            throw $exception;
        }

        return response()->json(['complaint' => $updated]);
    }

    public function payoutEvidence(Request $request, Complaint $complaint, OrderCaseWorkflowService $workflow): StreamedResponse|Response
    {
        $user = $request->user();
        abort_unless($user && (
            $user->role === Role::ADMIN
            || $complaint->opened_by === $user->id
            || $complaint->respondent_id === $user->id && $user->role === Role::SELLER
        ), 403);
        abort_unless(filled($complaint->payout_evidence_path), 404);
        $disk = Storage::disk('case_media');
        $stream = $disk->readStream($complaint->payout_evidence_path);
        if (! is_resource($stream)) {
            throw new \RuntimeException('The saved payout evidence could not be opened.');
        }
        try {
            $mime = (new \finfo(FILEINFO_MIME_TYPE))->buffer((string) fread($stream, 8192)) ?: 'application/octet-stream';
        } finally {
            fclose($stream);
        }

        return $workflow->streamPath($complaint->payout_evidence_path, $mime, $request->boolean('original'));
    }
}
