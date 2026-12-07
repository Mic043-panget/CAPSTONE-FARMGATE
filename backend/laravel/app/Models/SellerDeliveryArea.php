<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SellerDeliveryArea extends Model
{
    protected $fillable = [
        'area_type',
        'area_code',
        'municipality_code',
        'municipality_name',
        'area_name',
        'fee',
    ];

    protected function casts(): array
    {
        return ['fee' => 'decimal:2'];
    }

    public function sellerProfile(): BelongsTo
    {
        return $this->belongsTo(SellerProfile::class);
    }
}
