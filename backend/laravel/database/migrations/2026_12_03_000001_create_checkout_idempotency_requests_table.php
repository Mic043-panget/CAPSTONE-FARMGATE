<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('checkout_idempotency_requests', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('buyer_id')->constrained('users')->restrictOnDelete();
            $table->string('idempotency_key', 100);
            $table->char('request_hash', 64);
            $table->string('status', 20)->default('PROCESSING');
            $table->json('order_ids')->nullable();
            $table->text('checkout_url')->nullable();
            $table->timestamps();

            $table->unique(['buyer_id', 'idempotency_key'], 'checkout_idempotency_buyer_key_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('checkout_idempotency_requests');
    }
};
