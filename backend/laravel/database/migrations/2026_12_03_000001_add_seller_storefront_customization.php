<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->string('shop_banner_path')->nullable();
            $table->string('shop_primary_color', 7)->nullable();
            $table->string('shop_accent_color', 7)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->dropColumn(['shop_banner_path', 'shop_primary_color', 'shop_accent_color']);
        });
    }
};
