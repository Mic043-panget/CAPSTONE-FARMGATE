<?php

namespace App\Services;

use App\Models\Complaint;
use App\Models\Order;
use App\Models\SellerPayout;

class SellerClosureReadiness
{
    /**
     * @return array{outstanding_orders: int, pending_payouts: int, open_disputes: int}
     */
    public function counts(int $sellerId): array
    {
        return [
            'outstanding_orders' => Order::query()
                ->where('seller_id', $sellerId)
                ->where(fn ($query) => $query
                    ->whereNotIn('status', ['COMPLETED', 'CANCELLED', 'REJECTED'])
                    ->orWhere(fn ($completed) => $completed->where('status', 'COMPLETED')->where('payment_status', '!=', 'PAID')))
                ->count(),
            'pending_payouts' => SellerPayout::query()
                ->where('seller_id', $sellerId)
                ->whereIn('status', ['PENDING_SETUP', 'PENDING', 'PROCESSING', 'FAILED'])
                ->count(),
            'open_disputes' => Complaint::query()
                ->whereIn('status', ['OPEN', 'UNDER_REVIEW'])
                ->whereHas('order', fn ($query) => $query->where('seller_id', $sellerId))
                ->count(),
        ];
    }

    public function assertClear(array $counts): void
    {
        abort_if($counts['outstanding_orders'] > 0, 409, 'Resolve all active or unpaid orders before requesting shop closure.');
        abort_if($counts['pending_payouts'] > 0, 409, 'Complete or reconcile all outstanding payouts before requesting shop closure.');
        abort_if($counts['open_disputes'] > 0, 409, 'Resolve all open disputes before requesting shop closure.');
    }
}
