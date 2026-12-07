<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->string('fulfillment_mode', 24)->default('BOTH');
            $table->string('seller_delivery_pricing_mode', 24)->nullable();
            $table->decimal('seller_delivery_starting_fee', 10, 2)->nullable();
            $table->decimal('seller_delivery_included_km', 8, 2)->nullable();
            $table->decimal('seller_delivery_fee_per_km', 10, 2)->nullable();
            $table->decimal('seller_delivery_max_km', 8, 2)->nullable();
            $table->json('seller_payment_methods')->nullable();
        });

        Schema::create('seller_delivery_areas', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('seller_profile_id')->constrained()->cascadeOnDelete();
            $table->string('area_type', 16);
            $table->string('area_code', 20);
            $table->string('municipality_code', 20);
            $table->string('municipality_name', 120);
            $table->string('area_name', 120);
            $table->decimal('fee', 10, 2)->nullable();
            $table->timestamps();
            $table->unique(['seller_profile_id', 'area_type', 'area_code'], 'seller_delivery_areas_unique_area');
            $table->index(['seller_profile_id', 'municipality_code'], 'seller_delivery_areas_municipality_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('seller_delivery_areas');

        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->dropColumn([
                'fulfillment_mode',
                'seller_delivery_pricing_mode',
                'seller_delivery_starting_fee',
                'seller_delivery_included_km',
                'seller_delivery_fee_per_km',
                'seller_delivery_max_km',
                'seller_payment_methods',
            ]);
        });
    }
};
