<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->text('shop_description')->nullable();
            $table->json('opening_hours')->nullable();
            $table->timestamp('away_until')->nullable();
            $table->timestamp('selling_paused_at')->nullable();
            $table->timestamp('closure_requested_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->dropColumn([
                'shop_description',
                'opening_hours',
                'away_until',
                'selling_paused_at',
                'closure_requested_at',
            ]);
        });
    }
};
