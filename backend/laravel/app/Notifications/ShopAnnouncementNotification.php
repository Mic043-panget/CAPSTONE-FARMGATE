<?php

namespace App\Notifications;

use App\Contracts\FarmgateNotification;

class ShopAnnouncementNotification implements FarmgateNotification
{
    public function __construct(
        private readonly int $sellerId,
        private readonly string $sellerName,
        private readonly int $announcementId,
        private readonly string $title,
    ) {}

    public function toArray(object $notifiable): array
    {
        return [
            'type' => 'shop_announcement',
            'seller_id' => $this->sellerId,
            'seller_name' => $this->sellerName,
            'announcement_id' => $this->announcementId,
            'title' => $this->title,
            'message' => $this->sellerName.' shared a new shop announcement.',
        ];
    }
}
