<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class UserFeatureIntroduction extends Model
{
    protected $fillable = [
        'user_id',
        'workspace_role',
        'feature_key',
        'feature_version',
        'acknowledged_at',
    ];

    protected function casts(): array
    {
        return [
            'feature_version' => 'integer',
            'acknowledged_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
