<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->string('gcash_qr_path')->nullable();
            $table->string('qrph_qr_path')->nullable();
        });

        Schema::table('orders', function (Blueprint $table): void {
            $table->string('payment_qr_path_snapshot')->nullable();
            $table->string('payment_qr_mime_type_snapshot', 100)->nullable();
        });

        Schema::create('order_payment_proofs', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->constrained()->cascadeOnDelete();
            $table->foreignId('buyer_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('seller_id')->constrained('users')->restrictOnDelete();
            $table->string('image_path');
            $table->char('image_sha256', 64);
            $table->string('image_mime_type', 100);
            $table->string('status', 16)->default('PENDING');
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('rejection_reason')->nullable();
            $table->timestamp('submitted_at');
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();

            $table->index(['order_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('order_payment_proofs');

        Schema::table('orders', function (Blueprint $table): void {
            $table->dropColumn(['payment_qr_path_snapshot', 'payment_qr_mime_type_snapshot']);
        });

        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->dropColumn(['gcash_qr_path', 'qrph_qr_path']);
        });
    }
};
