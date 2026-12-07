<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SellerCashCollection extends Model
{
    protected $fillable = [
        'order_id',
        'seller_id',
        'recorded_by',
        'delivery_method',
        'amount_cents',
        'reference',
        'collected_at',
        'settlement_status',
    ];

    protected function casts(): array
    {
        return [
            'amount_cents' => 'integer',
            'collected_at' => 'datetime',
        ];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function seller(): BelongsTo
    {
        return $this->belongsTo(User::class, 'seller_id');
    }

    public function recordedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by');
    }
}
