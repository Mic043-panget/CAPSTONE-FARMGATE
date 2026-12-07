<?php

namespace App\Models;

use App\Enums\Role;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ProductImage extends Model
{
    use HasFactory, \Illuminate\Database\Eloquent\SoftDeletes;

    protected $fillable = ['url', 'alt_text', 'sort_order'];

    public function listing(): BelongsTo
    {
        return $this->belongsTo(LivestockListing::class, 'listing_id');
    }

    public function getUrlAttribute(?string $value): ?string
    {
        if (($this->attributes['storage_disk'] ?? 'public') !== 'seller_private') {
            return $value;
        }

        $sellerId = $this->listing?->seller_id;
        $viewer = auth()->user();
        if ($viewer?->role === Role::ADMIN) {
            return route('admin.listing-media.show', ['image' => $this->getKey()]);
        }
        if ($viewer?->role === Role::SELLER && $viewer->id === $sellerId) {
            return route('seller.listing-media.show', ['image' => $this->getKey()]);
        }

        return route('listing-media.public', ['image' => $this->getKey()]);
    }
}
