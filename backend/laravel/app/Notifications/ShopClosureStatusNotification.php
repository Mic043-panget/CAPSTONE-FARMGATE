<?php

namespace App\Notifications;

use App\Contracts\FarmgateNotification;

class ShopClosureStatusNotification implements FarmgateNotification
{
    public function __construct(
        private readonly int $requestId,
        private readonly string $status,
        private readonly ?string $reason,
    ) {}

    public function toArray(object $notifiable): array
    {
        return [
            'type' => 'shop_closure_status',
            'closure_request_id' => $this->requestId,
            'status' => $this->status,
            'reason' => $this->reason,
            'message' => $this->status === 'APPROVED'
                ? 'Your shop closure request has been approved.'
                : 'Your shop closure request needs your attention.',
        ];
    }
}
