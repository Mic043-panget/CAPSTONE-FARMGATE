<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->boolean('feature_introductions_enabled')->default(false);
        });

        Schema::create('user_feature_introductions', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('workspace_role', 16);
            $table->string('feature_key', 100);
            $table->unsignedSmallInteger('feature_version');
            $table->timestamp('acknowledged_at');
            $table->timestamps();
            $table->unique(
                ['user_id', 'workspace_role', 'feature_key', 'feature_version'],
                'ufi_user_role_key_ver_unique',
            );
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_feature_introductions');

        Schema::table('users', function (Blueprint $table): void {
            $table->dropColumn('feature_introductions_enabled');
        });
    }
};
