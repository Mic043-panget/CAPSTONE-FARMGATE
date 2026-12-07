<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class OrderFulfillment extends Model
{
    protected $fillable = [
        'order_id',
        'delivery_method',
        'status',
        'seller_delivery_started_at',
        'handed_over_at',
        'handed_over_by',
        'recipient_name',
        'delivery_proof_path',
        'delivery_proof_sha256',
        'delivery_proof_mime_type',
        'proof_captured_at',
        'proof_recorded_at',
        'proof_recorded_by',
        'delivery_notes',
        'buyer_confirmed_at',
        'buyer_confirmed_by',
    ];

    protected $hidden = [
        'delivery_proof_path',
        'delivery_proof_sha256',
        'delivery_proof_mime_type',
    ];

    protected function casts(): array
    {
        return [
            'seller_delivery_started_at' => 'datetime',
            'handed_over_at' => 'datetime',
            'proof_captured_at' => 'datetime',
            'proof_recorded_at' => 'datetime',
            'buyer_confirmed_at' => 'datetime',
        ];
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function handedOverBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'handed_over_by');
    }

    public function proofRecordedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'proof_recorded_by');
    }

    public function buyerConfirmedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'buyer_confirmed_by');
    }

    public function cashCollection(): HasOne
    {
        return $this->hasOne(SellerCashCollection::class, 'order_id', 'order_id');
    }
}
