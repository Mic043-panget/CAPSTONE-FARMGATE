<?php

namespace App\Models;

use App\Enums\OrderStatus;
use App\Services\OrderReferenceGenerator;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use LogicException;

class Order extends Model
{
    use HasFactory, \Illuminate\Database\Eloquent\SoftDeletes;

    protected $fillable = ['buyer_id', 'seller_id', 'status', 'stock_reserved_at', 'delivery_method', 'payment_method', 'payment_status', 'paid_at', 'payment_qr_path_snapshot', 'payment_qr_mime_type_snapshot', 'shipping_address', 'seller_location_snapshot', 'delivery_distance_method', 'subtotal_amount', 'delivery_fee', 'platform_fee', 'order_processing_fee', 'transaction_fee', 'payment_processing_fee', 'buyer_service_fee', 'seller_fee', 'discount_amount', 'delivery_distance_km', 'delivery_base_fee_snapshot', 'delivery_rate_per_km_snapshot', 'platform_fee_rate_snapshot', 'total_amount'];

    protected $hidden = [
        'paymongo_checkout_session_id',
        'payment_qr_path_snapshot',
        'payment_qr_mime_type_snapshot',
    ];

    protected static function booted(): void
    {
        static::creating(function (Order $order): void {
            if (blank($order->order_reference)) {
                $order->order_reference = app(OrderReferenceGenerator::class)->generate((int) $order->seller_id);
            }
            if (blank($order->payment_reference)) {
                $order->payment_reference = static::newPublicReference('PAY');
            }
        });

        static::updating(function (Order $order): void {
            if ($order->isDirty(['order_reference', 'payment_reference'])) {
                throw new LogicException('Order and payment references cannot be changed after creation.');
            }
        });

        static::updated(function (Order $order): void {
            if (! $order->wasChanged(['status', 'payment_status'])
                || $order->status !== OrderStatus::COMPLETED
                || $order->payment_status !== 'PAID') {
                return;
            }

            $referral = DB::table('seller_referrals')
                ->join('seller_referral_codes', 'seller_referral_codes.id', '=', 'seller_referrals.referral_code_id')
                ->where('referred_user_id', $order->buyer_id)
                ->where('seller_referral_codes.rewards_enabled', true)
                ->whereNull('qualifying_order_id')
                ->lockForUpdate()
                ->select('seller_referrals.id')
                ->first();
            if ($referral) {
                DB::table('seller_referrals')
                    ->where('id', $referral->id)
                    ->whereNull('qualifying_order_id')
                    ->update([
                        'qualifying_order_id' => $order->id,
                        'reward_status' => 'QUALIFIED',
                        'qualified_at' => now(),
                        'updated_at' => now(),
                    ]);
            }
        });
    }

    private static function newPublicReference(string $type): string
    {
        do {
            $reference = sprintf('FG-%s-%d-%s', $type, now()->year, Str::upper(Str::random(6)));
        } while (static::query()->where('payment_reference', $reference)->exists());

        return $reference;
    }

    protected function casts(): array
    {
        return [
            'status' => OrderStatus::class,
            'stock_reserved_at' => 'datetime',
            'paid_at' => 'datetime',
            'shipping_address' => 'array',
            'seller_location_snapshot' => 'array',
            'total_amount' => 'decimal:2',
            'subtotal_amount' => 'decimal:2',
            'delivery_fee' => 'decimal:2',
            'platform_fee' => 'decimal:2',
            'delivery_distance_km' => 'decimal:2',
            'order_processing_fee' => 'decimal:2',
            'transaction_fee' => 'decimal:2',
            'payment_processing_fee' => 'decimal:2',
            'buyer_service_fee' => 'decimal:2',
            'seller_fee' => 'decimal:2',
            'discount_amount' => 'decimal:2',
            'delivery_base_fee_snapshot' => 'decimal:2',
            'delivery_rate_per_km_snapshot' => 'decimal:2',
            'platform_fee_rate_snapshot' => 'decimal:4',
        ];
    }

    public function buyer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'buyer_id');
    }

    public function seller(): BelongsTo
    {
        return $this->belongsTo(User::class, 'seller_id');
    }

    public function items(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    public function delivery(): HasOne
    {
        return $this->hasOne(Delivery::class);
    }

    public function fulfillment(): HasOne
    {
        return $this->hasOne(OrderFulfillment::class);
    }

    public function latestPaymentProof(): HasOne
    {
        return $this->hasOne(OrderPaymentProof::class)->latestOfMany();
    }

    public function paymentProofs(): HasMany
    {
        return $this->hasMany(OrderPaymentProof::class);
    }

    public function sellerCashCollection(): HasOne
    {
        return $this->hasOne(SellerCashCollection::class);
    }

    public function codCollection(): HasOne
    {
        return $this->hasOne(CodCollection::class);
    }

    public function sellerPayout(): HasOne
    {
        return $this->hasOne(SellerPayout::class);
    }

    public function complaints(): HasMany
    {
        return $this->hasMany(Complaint::class);
    }

    public function statusHistory(): HasMany
    {
        return $this->hasMany(OrderStatusHistory::class)->latest();
    }

    public function activities(): HasMany
    {
        return $this->hasMany(OrderActivity::class)->with('actor:id,name')->latest();
    }

    public function emailDeliveries(): HasMany
    {
        return $this->hasMany(OrderStatusEmailDelivery::class);
    }
}
