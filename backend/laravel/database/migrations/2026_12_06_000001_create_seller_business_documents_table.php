<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('seller_business_documents', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('seller_profile_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('document_type', 8);
            $table->text('encrypted_path');
            $table->string('mime_type', 120);
            $table->unsignedBigInteger('size');
            $table->timestamp('uploaded_at');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('seller_business_documents');
    }
};
