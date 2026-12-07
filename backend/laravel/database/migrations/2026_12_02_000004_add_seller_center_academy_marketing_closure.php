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
            $table->string('shop_status', 24)->default('OPEN')->index();
        });

        Schema::create('seller_academy_lessons', function (Blueprint $table): void {
            $table->id();
            $table->string('module_key', 40)->index();
            $table->string('title', 160);
            $table->string('slug', 180)->unique();
            $table->longText('content');
            $table->unsignedSmallInteger('estimated_minutes');
            $table->unsignedSmallInteger('sort_order')->unique();
            $table->boolean('is_active')->default(true)->index();
            $table->timestamps();
        });

        Schema::create('seller_academy_progress', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('seller_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('lesson_id')->constrained('seller_academy_lessons')->restrictOnDelete();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();
            $table->unique(['seller_id', 'lesson_id']);
        });

        Schema::create('seller_shop_followers', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('seller_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('buyer_id')->constrained('users')->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['seller_id', 'buyer_id']);
            $table->index(['buyer_id', 'created_at']);
        });

        Schema::create('seller_announcements', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('seller_id')->constrained('users')->restrictOnDelete();
            $table->string('title', 160);
            $table->text('message');
            $table->string('media_path', 255)->nullable();
            $table->string('publication_status', 20)->default('DRAFT')->index();
            $table->string('notification_status', 24)->default('NOT_SENT');
            $table->timestamp('published_at')->nullable();
            $table->timestamps();
            $table->index(['seller_id', 'publication_status', 'published_at'], 'seller_announcements_seller_status_published_idx');
        });

        Schema::create('seller_vouchers', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('seller_id')->constrained('users')->restrictOnDelete();
            $table->string('code', 40);
            $table->string('discount_type', 16);
            $table->decimal('discount_value', 12, 2);
            $table->decimal('minimum_order_amount', 12, 2)->default(0);
            $table->decimal('maximum_discount', 12, 2)->nullable();
            $table->unsignedInteger('redemption_limit')->nullable();
            $table->dateTime('starts_at');
            $table->dateTime('expires_at');
            $table->string('status', 16)->default('ACTIVE')->index();
            $table->timestamps();
            $table->unique(['seller_id', 'code']);
            $table->index(['seller_id', 'status', 'starts_at', 'expires_at']);
        });

        Schema::create('seller_voucher_redemptions', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('voucher_id')->constrained('seller_vouchers')->restrictOnDelete();
            $table->foreignId('seller_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('buyer_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('order_id')->unique()->constrained()->restrictOnDelete();
            $table->unsignedBigInteger('discount_amount_cents');
            $table->timestamp('redeemed_at');
            $table->timestamps();
            $table->unique(['voucher_id', 'buyer_id']);
            $table->index(['voucher_id', 'redeemed_at']);
        });

        Schema::create('seller_referral_codes', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('seller_id')->unique()->constrained('users')->restrictOnDelete();
            $table->string('code', 24)->unique();
            $table->boolean('is_active')->default(true);
            $table->boolean('rewards_enabled')->default(false);
            $table->timestamps();
        });

        Schema::create('seller_referrals', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('referral_code_id')->constrained('seller_referral_codes')->restrictOnDelete();
            $table->foreignId('seller_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('referrer_user_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('referred_user_id')->unique()->constrained('users')->restrictOnDelete();
            $table->foreignId('qualifying_order_id')->nullable()->unique()->constrained('orders')->restrictOnDelete();
            $table->foreignId('reward_voucher_id')->nullable()->constrained('seller_vouchers')->restrictOnDelete();
            $table->string('reward_status', 24)->default('UNQUALIFIED')->index();
            $table->timestamp('qualified_at')->nullable();
            $table->timestamps();
            $table->index(['seller_id', 'reward_status', 'created_at']);
        });

        Schema::create('seller_closure_requests', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('seller_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('active_seller_id')->nullable()->unique()->constrained('users')->restrictOnDelete();
            $table->string('status', 24)->default('PENDING')->index();
            $table->text('seller_reason');
            $table->text('review_reason')->nullable();
            $table->unsignedInteger('outstanding_orders_at_request')->default(0);
            $table->unsignedInteger('pending_payouts_at_request')->default(0);
            $table->unsignedInteger('open_disputes_at_request')->default(0);
            $table->timestamp('requested_at');
            $table->timestamp('reviewed_at')->nullable();
            $table->foreignId('reviewer_id')->nullable()->constrained('users')->restrictOnDelete();
            $table->timestamps();
            $table->index(['seller_id', 'requested_at']);
        });

        Schema::create('seller_closure_request_histories', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('closure_request_id')->constrained('seller_closure_requests')->restrictOnDelete();
            $table->foreignId('actor_id')->constrained('users')->restrictOnDelete();
            $table->string('action', 24);
            $table->string('from_status', 24)->nullable();
            $table->string('to_status', 24);
            $table->text('reason')->nullable();
            $table->timestamps();
            $table->index(['closure_request_id', 'created_at'], 'seller_closure_hist_request_created_idx');
        });

        $now = now();
        DB::table('seller_academy_lessons')->insert([
            ['module_key' => 'get-started', 'title' => 'Welcome to Farmgate', 'slug' => 'welcome-to-farmgate', 'content' => 'Farmgate connects local livestock sellers with buyers through a managed marketplace. Keep your account details accurate, use the seller workspace for listings and orders, and contact Farmgate support when a marketplace process is unclear.', 'estimated_minutes' => 2, 'sort_order' => 1, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'get-started', 'title' => 'Open your farm', 'slug' => 'open-your-farm', 'content' => 'Choose a clear farm name and add a current farm picture in Settings. Your existing account role and verification status control what buyers can see; completing profile fields never replaces required review or approval.', 'estimated_minutes' => 3, 'sort_order' => 2, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'get-started', 'title' => 'Get your farm ready', 'slug' => 'get-your-farm-ready', 'content' => 'Confirm your pickup location, contact information, and availability before publishing listings. Keep operating information current and review seller notices for verification, delivery, and account requirements.', 'estimated_minutes' => 3, 'sort_order' => 3, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'list-livestock', 'title' => 'Create your first livestock listing', 'slug' => 'create-first-listing', 'content' => 'Open My listings and provide the category, animal details, quantity, pricing unit, and pickup information requested by the form. Save a draft if details are not ready. Listings remain subject to Farmgate publication and moderation rules.', 'estimated_minutes' => 4, 'sort_order' => 4, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'list-livestock', 'title' => 'Take clear livestock photos', 'slug' => 'clear-livestock-photos', 'content' => 'Use recent, well-lit photos that show the animal clearly and accurately. Avoid filters, unrelated images, private documents, and images that you do not have permission to use.', 'estimated_minutes' => 2, 'sort_order' => 5, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'list-livestock', 'title' => 'Write accurate descriptions and prices', 'slug' => 'accurate-descriptions-and-prices', 'content' => 'Describe observable details truthfully, including breed where known, age, sex, health information, and any relevant limitations. Set the correct price unit and update the listing promptly if availability or price changes.', 'estimated_minutes' => 3, 'sort_order' => 6, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'list-livestock', 'title' => 'Livestock categories and listing requirements', 'slug' => 'categories-and-requirements', 'content' => 'Select the closest supported category and complete each field required for that listing type. Do not list prohibited, unavailable, or misrepresented animals. If a listing is returned for correction, review the reason and update the facts before resubmitting.', 'estimated_minutes' => 3, 'sort_order' => 7, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'list-livestock', 'title' => 'Manage stock and availability', 'slug' => 'manage-stock-and-availability', 'content' => 'Keep quantities accurate and pause or edit listings when stock changes. Farmgate reserves stock during checkout and records completed orders; do not accept off-platform payment requests that bypass the order record.', 'estimated_minutes' => 3, 'sort_order' => 8, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'orders-money', 'title' => 'Handle livestock orders', 'slug' => 'handle-livestock-orders', 'content' => 'Review new orders in the seller Orders page, confirm only orders you can fulfill, and use the recorded status actions as work progresses. Keep communication and important decisions attached to the relevant order when possible.', 'estimated_minutes' => 4, 'sort_order' => 9, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'orders-money', 'title' => 'Receive payments safely', 'slug' => 'receive-payments-safely', 'content' => 'Use only payment methods shown in Farmgate checkout and the order record. Farmgate administrators manage payout setup and reconciliation; never share passwords, OTPs, wallet PINs, or financial credentials in chat.', 'estimated_minutes' => 3, 'sort_order' => 10, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'orders-money', 'title' => 'Delivery and self-pickup', 'slug' => 'delivery-and-self-pickup', 'content' => 'Follow the delivery method recorded on each order. Confirm handover or delivery only after the actual event, provide required evidence through the order workflow, and keep the pickup location and instructions accurate.', 'estimated_minutes' => 3, 'sort_order' => 11, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'grow-farm', 'title' => 'Communicate with buyers', 'slug' => 'communicate-with-buyers', 'content' => 'Answer questions clearly and respectfully using Farmgate chat. Do not request sensitive credentials or move a marketplace transaction off-platform to avoid its records or protections.', 'estimated_minutes' => 2, 'sort_order' => 12, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'grow-farm', 'title' => 'Reviews, complaints, and returns', 'slug' => 'reviews-complaints-and-returns', 'content' => 'Read buyer feedback and respond to order cases with relevant, factual information. Preserve receipts and delivery evidence in the designated workflow. Farmgate administrators review disputes under the current platform policy.', 'estimated_minutes' => 3, 'sort_order' => 13, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'grow-farm', 'title' => 'Promotions and shop marketing', 'slug' => 'promotions-and-shop-marketing', 'content' => 'Use approved promotion and announcement tools responsibly. Make discounts and availability accurate, contact only buyers who opted in to shop announcements, and do not claim guarantees or rewards that Farmgate has not approved.', 'estimated_minutes' => 3, 'sort_order' => 14, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['module_key' => 'grow-farm', 'title' => 'Account security and support', 'slug' => 'account-security-and-support', 'content' => 'Use a unique password, enable available account protections, and verify unexpected requests through official Farmgate channels. Report suspicious access, payment messages, or listing activity promptly; never share a sign-in code.', 'estimated_minutes' => 3, 'sort_order' => 15, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
        ]);
    }

    public function down(): void
    {
        Schema::dropIfExists('seller_closure_request_histories');
        Schema::dropIfExists('seller_closure_requests');
        Schema::dropIfExists('seller_referrals');
        Schema::dropIfExists('seller_referral_codes');
        Schema::dropIfExists('seller_voucher_redemptions');
        Schema::dropIfExists('seller_vouchers');
        Schema::dropIfExists('seller_announcements');
        Schema::dropIfExists('seller_shop_followers');
        Schema::dropIfExists('seller_academy_progress');
        Schema::dropIfExists('seller_academy_lessons');

        Schema::table('seller_profiles', function (Blueprint $table): void {
            $table->dropIndex(['shop_status']);
            $table->dropColumn('shop_status');
        });
    }
};
