<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->boolean('seller_delivery_enabled')->default(false);
            $table->text('pickup_instructions')->nullable();
        });

        Schema::create('order_fulfillments', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('delivery_method', 32);
            $table->string('status', 48)->default('PENDING');
            $table->timestamp('seller_delivery_started_at')->nullable();
            $table->timestamp('handed_over_at')->nullable();
            $table->foreignId('handed_over_by')->nullable()->constrained('users')->restrictOnDelete();
            $table->string('recipient_name', 160)->nullable();
            $table->string('delivery_proof_path')->nullable();
            $table->string('delivery_proof_sha256', 64)->nullable();
            $table->string('delivery_proof_mime_type', 80)->nullable();
            $table->timestamp('proof_captured_at')->nullable();
            $table->timestamp('proof_recorded_at')->nullable();
            $table->foreignId('proof_recorded_by')->nullable()->constrained('users')->restrictOnDelete();
            $table->text('delivery_notes')->nullable();
            $table->timestamp('buyer_confirmed_at')->nullable();
            $table->foreignId('buyer_confirmed_by')->nullable()->constrained('users')->restrictOnDelete();
            $table->timestamps();
            $table->index(['delivery_method', 'status']);
        });

        Schema::create('seller_cash_collections', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->unique()->constrained()->cascadeOnDelete();
            $table->foreignId('seller_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('recorded_by')->constrained('users')->restrictOnDelete();
            $table->string('delivery_method', 32);
            $table->unsignedBigInteger('amount_cents');
            $table->string('reference', 48)->unique();
            $table->timestamp('collected_at');
            $table->string('settlement_status', 48)->default('DIRECT_SELLER_COLLECTION_REQUIRES_REVIEW');
            $table->timestamps();
            $table->index(['seller_id', 'collected_at']);
        });

        DB::table('orders')
            ->whereIn('delivery_method', ['SELF_PICKUP', 'SELLER_DELIVERY'])
            ->select(['id', 'delivery_method', 'status'])
            ->orderBy('id')
            ->chunk(500, function ($orders): void {
                $now = now();
                $rows = $orders->map(fn (object $order): array => [
                    'order_id' => $order->id,
                    'delivery_method' => $order->delivery_method,
                    'status' => match ($order->status) {
                        'READY_FOR_PICKUP' => 'READY',
                        'PENDING_CONFIRMATION', 'CONFIRMED', 'PREPARING' => 'PENDING',
                        default => 'LEGACY_RECORD_ONLY',
                    },
                    'created_at' => $now,
                    'updated_at' => $now,
                ])->all();

                if ($rows !== []) {
                    DB::table('order_fulfillments')->insert($rows);
                }
            });
    }

    public function down(): void
    {
        Schema::dropIfExists('seller_cash_collections');
        Schema::dropIfExists('order_fulfillments');

        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->dropColumn(['seller_delivery_enabled', 'pickup_instructions']);
        });
    }
};
