<?php

use App\Http\Controllers\Api\AccountSettingsController;
use App\Http\Controllers\Api\Admin\ComplaintController as AdminComplaintController;
use App\Http\Controllers\Api\Admin\DashboardController as AdminDashboardController;
use App\Http\Controllers\Api\Admin\EmailDeliveryController as AdminEmailDeliveryController;
use App\Http\Controllers\Api\Admin\ListingController as AdminListingController;
use App\Http\Controllers\Api\Admin\OverviewController as AdminOverviewController;
use App\Http\Controllers\Api\Admin\ReviewModerationController;
use App\Http\Controllers\Api\Admin\SellerCenterAdminController;
use App\Http\Controllers\Api\Admin\SettingsController as AdminSettingsController;
use App\Http\Controllers\Api\Admin\UserAccountController;
use App\Http\Controllers\Api\AiListingSearchController;
use App\Http\Controllers\Api\AnalyticsController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\Buyer\AddressController as BuyerAddressController;
use App\Http\Controllers\Api\Buyer\ComplaintController as BuyerComplaintController;
use App\Http\Controllers\Api\Buyer\DashboardController as BuyerDashboardController;
use App\Http\Controllers\Api\Buyer\ReviewController as BuyerReviewController;
use App\Http\Controllers\Api\CartController;
use App\Http\Controllers\Api\CategoryController;
use App\Http\Controllers\Api\ChatController;
use App\Http\Controllers\Api\CheckoutController;
use App\Http\Controllers\Api\CodReceivingMethodController;
use App\Http\Controllers\Api\CodRemittanceController;
use App\Http\Controllers\Api\DeliveryController;
use App\Http\Controllers\Api\DeliveryTrackingController;
use App\Http\Controllers\Api\EventController;
use App\Http\Controllers\Api\FeatureIntroductionController;
use App\Http\Controllers\Api\InterestController;
use App\Http\Controllers\Api\ListingController;
use App\Http\Controllers\Api\ListingMediaController;
use App\Http\Controllers\Api\NotificationController;
use App\Http\Controllers\Api\OrderController;
use App\Http\Controllers\Api\OrderPaymentController;
use App\Http\Controllers\Api\PhoneVerificationController;
use App\Http\Controllers\Api\PromotionPageController;
use App\Http\Controllers\Api\PublicSellerShopController;
use App\Http\Controllers\Api\PushSubscriptionController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\Rider\DashboardController as RiderDashboardController;
use App\Http\Controllers\Api\RiderApplicationController;
use App\Http\Controllers\Api\RiderController;
use App\Http\Controllers\Api\RiderPayoutController;
use App\Http\Controllers\Api\Seller\ComplaintController as SellerComplaintController;
use App\Http\Controllers\Api\Seller\DashboardController as SellerDashboardController;
use App\Http\Controllers\Api\Seller\FulfillmentSettingsController;
use App\Http\Controllers\Api\Seller\ProfileController as SellerProfileController;
use App\Http\Controllers\Api\Seller\PromotionController as SellerPromotionController;
use App\Http\Controllers\Api\Seller\ReviewController as SellerReviewController;
use App\Http\Controllers\Api\Seller\SellerAcademyController;
use App\Http\Controllers\Api\Seller\SellerCenterController;
use App\Http\Controllers\Api\Seller\SellerClosureController;
use App\Http\Controllers\Api\Seller\ShopProfileController as SellerShopProfileController;
use App\Http\Controllers\Api\SellerInventoryController;
use App\Http\Controllers\Api\SellerPayoutDestinationController;
use App\Http\Controllers\Api\SellerPayoutPolicyController;
use App\Http\Controllers\Api\SellerRegistrationPhoneVerificationController;
use App\Http\Middleware\EnsureApprovedRider;
use App\Http\Middleware\MaintenanceMode;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::middleware(MaintenanceMode::class)->group(function (): void {
    Route::get('/health', function () {
        return response()->json([
            'status' => 'ok',
            'application' => config('app.name'),
        ]);
    });

    Route::get('/notifications/push-config', [PushSubscriptionController::class, 'config']);
    Route::get('/categories', [CategoryController::class, 'index']);
    Route::post('/listings/ai-search', AiListingSearchController::class)->middleware('throttle:ai-listing-search');
    Route::get('/listings', [ListingController::class, 'index']);
    Route::post('/listings/nearby', [ListingController::class, 'index']);
    Route::get('/listings/{listing}', [ListingController::class, 'show']);
    Route::get('/listing-media/{image}', [ListingMediaController::class, 'public'])->name('listing-media.public');
    Route::get('/promotions', [PromotionPageController::class, 'index']);
    Route::get('/promotions/{promotion}', [PromotionPageController::class, 'show']);
    Route::get('/sellers/locations', [PublicSellerShopController::class, 'locations'])->middleware('throttle:60,1');
    Route::get('/sellers/{seller}/shop', [PublicSellerShopController::class, 'show']);
    Route::get('/sellers/{seller}/followers', [SellerCenterController::class, 'followerCount'])->whereNumber('seller');
    Route::get('/sellers/{seller}/announcements', [SellerCenterController::class, 'publicAnnouncements'])->whereNumber('seller');
    Route::get('/sellers/{seller}/shop-image', [ListingMediaController::class, 'publicShop'])->name('seller.shop-image.public');
    Route::get('/sellers/{seller}/shop-banner', [ListingMediaController::class, 'publicShopBanner'])->name('seller.shop-banner.public');
    Route::get('/events', [EventController::class, 'publicIndex']);
    Route::get('/review-media/{media}', [BuyerReviewController::class, 'publicMedia'])->name('review-media.public');
    Route::get('/orders/verify/{reference}', [OrderController::class, 'verify'])
        ->where('reference', 'FG-(?:[A-Z]{2}-S[0-9]{5,}-P[0-9]{5,}-[23456789A-HJ-NP-Z]{16}|[A-F0-9]{32})')
        ->middleware('throttle:30,1');

    Route::middleware('web')->group(function (): void {
        Route::get('/rider-registration/policy', [RiderApplicationController::class, 'policy']);
        Route::get('/seller-registration/locations', [AuthController::class, 'sellerRegistrationLocations'])->middleware('throttle:30,1');
        Route::get('/seller-registration/locations/{municipalityCode}/barangays', [AuthController::class, 'sellerRegistrationBarangays'])
            ->where('municipalityCode', '[0-9]{10}')
            ->middleware('throttle:60,1');
        Route::get('/auth/google/redirect', [AuthController::class, 'redirectToGoogle'])->middleware('throttle:auth');
        Route::get('/auth/google/callback', [AuthController::class, 'handleGoogleCallback'])->middleware('throttle:auth');
        Route::get('/auth/seller/google-completion', [AuthController::class, 'googleSellerCompletion'])->middleware('throttle:auth');

        Route::middleware('throttle:auth')->group(function (): void {
            Route::post('/auth/register', [AuthController::class, 'register']);
            Route::post('/auth/seller/google-completion', [AuthController::class, 'completeGoogleSellerRegistration']);
            Route::post('/rider-registration', [RiderApplicationController::class, 'register'])->middleware('throttle:auth');
            Route::post('/auth/seller-registration/phone/send', [SellerRegistrationPhoneVerificationController::class, 'send'])->middleware('throttle:5,1');
            Route::post('/auth/seller-registration/phone/verify', [SellerRegistrationPhoneVerificationController::class, 'verify'])->middleware('throttle:10,1');
            Route::post('/auth/login', [AuthController::class, 'login']);
            Route::post('/auth/forgot-password', [AuthController::class, 'sendResetLink']);
            Route::post('/auth/reset-password', [AuthController::class, 'resetPassword']);
        });

        Route::post('/chat/guest-messages', [ChatController::class, 'sendGuest'])->middleware('throttle:chat');

        Route::middleware('auth:sanctum')->group(function (): void {
            Route::post('/sellers/{seller}/follow', [SellerCenterController::class, 'follow'])->whereNumber('seller')->middleware('throttle:30,1');
            Route::delete('/sellers/{seller}/follow', [SellerCenterController::class, 'unfollow'])->whereNumber('seller')->middleware('throttle:30,1');
            Route::get('/seller/listing-media/{image}', [ListingMediaController::class, 'seller'])->name('seller.listing-media.show');
            Route::get('/seller/shop-image', [ListingMediaController::class, 'sellerShop'])->name('seller.shop-image.show');
            Route::get('/admin/listing-media/{image}', [ListingMediaController::class, 'admin'])->name('admin.listing-media.show');
            Route::get('/admin/sellers/{seller}/shop-image', [ListingMediaController::class, 'adminShop'])->whereNumber('seller')->name('admin.seller-shop-image.show');
            Route::get('/auth/user', [AuthController::class, 'user']);
            Route::get('/rider/application', [RiderApplicationController::class, 'show']);
            Route::get('/rider/earnings', [RiderPayoutController::class, 'earnings'])->middleware(EnsureApprovedRider::class);
            Route::get('/rider/payout-destination', [RiderPayoutController::class, 'showDestination'])->middleware(EnsureApprovedRider::class);
            Route::put('/rider/payout-destination', [RiderPayoutController::class, 'saveDestination'])->middleware(['throttle:5,1', EnsureApprovedRider::class]);
            Route::post('/rider/application/draft', [RiderApplicationController::class, 'saveDraft'])->middleware('throttle:10,1');
            Route::post('/rider/application/submit', [RiderApplicationController::class, 'submit'])->middleware('throttle:10,1');
            Route::post('/rider/vehicle-change', [RiderApplicationController::class, 'vehicleChange'])->middleware('throttle:10,1');
            Route::get('/rider-documents/{document}', [RiderApplicationController::class, 'document'])->middleware('signed')->name('rider-documents.show');
            Route::post('/profile/phone/send', [PhoneVerificationController::class, 'send'])->middleware('throttle:5,1');
            Route::post('/profile/phone/verify', [PhoneVerificationController::class, 'verify'])->middleware('throttle:10,1');
            Route::put('/profile', [AuthController::class, 'updateProfile'])->middleware('throttle:6,1');
            Route::put('/profile/password', [AuthController::class, 'updatePassword'])->middleware('throttle:10,1');
            Route::post('/profile/photo', [AuthController::class, 'updatePhoto']);
            Route::delete('/profile/photo', [AuthController::class, 'deletePhoto']);
            Route::get('/profile/settings', [AccountSettingsController::class, 'show']);
            Route::put('/profile/settings', [AccountSettingsController::class, 'update']);
            Route::get('/feature-introductions', [FeatureIntroductionController::class, 'index']);
            Route::put('/feature-introductions/preferences', [FeatureIntroductionController::class, 'updatePreference'])->middleware('throttle:10,1');
            Route::post('/feature-introductions/acknowledge', [FeatureIntroductionController::class, 'acknowledge'])->middleware('throttle:30,1');
            Route::delete('/feature-introductions/acknowledgements', [FeatureIntroductionController::class, 'reset'])->middleware('throttle:5,1');
            Route::post('/profile/email/verification-notification', [AccountSettingsController::class, 'resendVerification'])->middleware('throttle:6,1');
            Route::post('/auth/logout', [AuthController::class, 'logout']);
            Route::get('/calendar', [EventController::class, 'calendar']);
            Route::get('/calendar/promotions/{promotion}', [EventController::class, 'showPromotion']);
            Route::get('/events/{event}', [EventController::class, 'show']);
            Route::post('/events', [EventController::class, 'store'])->middleware('throttle:20,1');
            Route::put('/events/{event}', [EventController::class, 'update'])->middleware('throttle:30,1');
            Route::post('/events/{event}/cancel', [EventController::class, 'cancel'])->middleware('throttle:30,1');
            Route::get('/events/{event}/history', [EventController::class, 'history']);
            Route::post('/categories', [CategoryController::class, 'store']);
            Route::get('/seller/listings', [ListingController::class, 'mine']);
            Route::get('/seller/inventory', [SellerInventoryController::class, 'index']);
            Route::get('/seller/inventory/orders/{orderReference}', [SellerInventoryController::class, 'orderDetails']);
            Route::get('/seller/profile', [SellerProfileController::class, 'show']);
            Route::get('/seller/fulfillment-settings', [FulfillmentSettingsController::class, 'show']);
            Route::patch('/seller/fulfillment-settings', [FulfillmentSettingsController::class, 'update'])->middleware('throttle:10,1');
            Route::get('/seller/payment-qr/{method}', [FulfillmentSettingsController::class, 'paymentQr'])
                ->where('method', 'GCASH|QRPH')
                ->name('seller.payment-qr');
            Route::post('/seller/payment-qr/{method}', [FulfillmentSettingsController::class, 'uploadPaymentQr'])
                ->where('method', 'GCASH|QRPH')
                ->middleware('throttle:10,1');
            Route::delete('/seller/payment-qr/{method}', [FulfillmentSettingsController::class, 'deletePaymentQr'])
                ->where('method', 'GCASH|QRPH')
                ->middleware('throttle:10,1');
            Route::put('/seller/delivery-areas', [FulfillmentSettingsController::class, 'updateAreas'])->middleware('throttle:10,1');
            Route::get('/seller/academy', [SellerAcademyController::class, 'index']);
            Route::post('/seller/academy/lessons/{lessonId}/start', [SellerAcademyController::class, 'start'])->whereNumber('lessonId')->middleware('throttle:30,1');
            Route::post('/seller/academy/lessons/{lessonId}/complete', [SellerAcademyController::class, 'complete'])->whereNumber('lessonId')->middleware('throttle:30,1');
            Route::get('/seller/center', [SellerCenterController::class, 'overview']);
            Route::post('/seller/announcements', [SellerCenterController::class, 'createAnnouncement'])->middleware('throttle:10,1');
            Route::post('/seller/announcements/{announcementId}/publish', [SellerCenterController::class, 'publishAnnouncement'])->whereNumber('announcementId')->middleware('throttle:5,1');
            Route::post('/seller/vouchers', [SellerCenterController::class, 'createVoucher'])->middleware('throttle:10,1');
            Route::patch('/seller/vouchers/{voucherId}', [SellerCenterController::class, 'updateVoucherStatus'])->whereNumber('voucherId')->middleware('throttle:10,1');
            Route::get('/seller/referral-code', [SellerCenterController::class, 'referralCode']);
            Route::post('/seller/referrals/claim', [SellerCenterController::class, 'claimReferral'])->middleware('throttle:5,1');
            Route::post('/seller/shop-closure-requests', [SellerClosureController::class, 'request'])->middleware('throttle:3,1');
            Route::put('/seller/profile/location', [SellerProfileController::class, 'update'])->middleware('throttle:10,1');
            Route::get('/seller/shop-profile', [SellerShopProfileController::class, 'show']);
            Route::put('/seller/shop-profile/details', [SellerShopProfileController::class, 'updateDetails'])->middleware('throttle:10,1');
            Route::put('/seller/shop-profile/design', [SellerShopProfileController::class, 'updateDesign'])->middleware('throttle:10,1');
            Route::get('/seller/shop-settings', [SellerShopProfileController::class, 'settings']);
            Route::put('/seller/shop-settings', [SellerShopProfileController::class, 'updateSettings'])->middleware('throttle:10,1');
            Route::get('/seller/shop/preview', [SellerShopProfileController::class, 'preview']);
            Route::post('/seller/shop-profile', [SellerShopProfileController::class, 'update'])->middleware('throttle:10,1');
            Route::get('/seller/shop-banner', [ListingMediaController::class, 'sellerShopBanner'])->name('seller.shop-banner.show');
            Route::post('/seller/verification/submit', [SellerShopProfileController::class, 'submitVerification'])->middleware('throttle:5,1');
            Route::get('/admin/seller-verifications', [SellerShopProfileController::class, 'adminIndex']);
            Route::get('/admin/seller-academy/lessons', [SellerCenterAdminController::class, 'academyLessons']);
            Route::put('/admin/seller-academy/lessons/{lessonId}', [SellerCenterAdminController::class, 'updateAcademyLesson'])->whereNumber('lessonId')->middleware('throttle:20,1');
            Route::get('/admin/seller-closure-requests', [SellerCenterAdminController::class, 'closureRequests']);
            Route::post('/admin/seller-closure-requests/{requestId}/decision', [SellerCenterAdminController::class, 'decideClosureRequest'])->whereNumber('requestId')->middleware('throttle:10,1');
            Route::get('/admin/seller-verifications/{seller}', [SellerShopProfileController::class, 'adminShow'])->whereNumber('seller');
            Route::post('/admin/seller-verifications/{seller}/document/reviewed', [SellerShopProfileController::class, 'adminMarkDocumentReviewed'])->whereNumber('seller')->middleware('throttle:10,1');
            Route::post('/admin/seller-verifications/{seller}/business-document/reviewed', [SellerShopProfileController::class, 'adminMarkBusinessDocumentReviewed'])->whereNumber('seller')->middleware('throttle:10,1');
            Route::post('/admin/seller-verifications/{seller}/decision', [SellerShopProfileController::class, 'adminDecision'])->whereNumber('seller')->middleware('throttle:10,1');
            Route::get('/admin/seller-verifications/{seller}/document', [SellerShopProfileController::class, 'adminDocument'])
                ->whereNumber('seller')
                ->middleware('signed')
                ->name('admin.seller-verification-document');
            Route::get('/admin/seller-verifications/{seller}/business-document', [SellerShopProfileController::class, 'adminBusinessDocument'])
                ->whereNumber('seller')
                ->middleware('signed')
                ->name('admin.seller-business-verification-document');
            Route::get('/seller/promotions', [SellerPromotionController::class, 'index']);
            Route::get('/seller/promotions/eligible-listings', [SellerPromotionController::class, 'eligibleListings']);
            Route::post('/seller/promotions', [SellerPromotionController::class, 'store'])->middleware('throttle:30,1');
            Route::put('/seller/promotions/{promotion}', [SellerPromotionController::class, 'update'])->middleware('throttle:30,1');
            Route::delete('/seller/promotions/{promotion}', [SellerPromotionController::class, 'destroy'])->middleware('throttle:30,1');
            Route::post('/seller/promotions/{promotion}/activate', [SellerPromotionController::class, 'activate'])->middleware('throttle:30,1');
            Route::post('/seller/promotions/{promotion}/pause', [SellerPromotionController::class, 'pause'])->middleware('throttle:30,1');
            Route::post('/seller/promotions/{promotion}/end', [SellerPromotionController::class, 'end'])->middleware('throttle:30,1');
            Route::get('/seller/events', [EventController::class, 'sellerIndex']);
            Route::post('/seller/events', [EventController::class, 'store'])->middleware('throttle:20,1');
            Route::post('/seller/listings', [ListingController::class, 'store']);
            Route::put('/seller/listings/{listing}', [ListingController::class, 'update']);
            Route::delete('/seller/listings/{listing}', [ListingController::class, 'destroy']);
            Route::post('/seller/listings/{listing}/cancel', [ListingController::class, 'cancel']);
            Route::post('/seller/listings/{listing}/submit', [ListingController::class, 'submit']);
            Route::get('/admin/listings', [AdminListingController::class, 'index']);
            Route::get('/admin/events', [EventController::class, 'adminIndex']);
            Route::get('/admin/events/{event}', [EventController::class, 'adminShow']);
            Route::patch('/admin/events/{event}', [EventController::class, 'decide'])->middleware('throttle:30,1');
            Route::get('/admin/listings/{listing}', [AdminListingController::class, 'show']);
            Route::post('/admin/listings/{listing}/moderation-retry', [AdminListingController::class, 'retryModeration']);
            Route::post('/admin/listings/{listing}/review', [AdminListingController::class, 'review']);
            Route::get('/admin/rider-applications', [RiderApplicationController::class, 'adminIndex']);
            Route::get('/admin/rider-policies', [RiderApplicationController::class, 'adminPolicy']);
            Route::put('/admin/rider-policies/draft', [RiderApplicationController::class, 'saveAdminPolicyDraft'])->middleware('throttle:10,1');
            Route::post('/admin/rider-policies/{policy}/approve', [RiderApplicationController::class, 'approveAdminPolicy'])->middleware('throttle:20,1');
            Route::post('/admin/rider-policies/{policy}/publish', [RiderApplicationController::class, 'publishAdminPolicy'])->middleware('throttle:20,1');
            Route::get('/admin/rider-applications/{application}', [RiderApplicationController::class, 'adminShow']);
            Route::patch('/admin/rider-applications/{application}', [RiderApplicationController::class, 'adminDecision']);
            Route::delete('/admin/rider-documents/{document}', [RiderApplicationController::class, 'deleteDocument']);
            Route::get('/admin/rider-vehicle-changes', [RiderApplicationController::class, 'adminVehicleChanges']);
            Route::get('/admin/rider-vehicle-changes/{change}', [RiderApplicationController::class, 'adminVehicleChangeShow']);
            Route::patch('/admin/rider-vehicle-changes/{change}', [RiderApplicationController::class, 'adminVehicleDecision']);
            Route::get('/admin/users', [AdminOverviewController::class, 'users']);
            Route::get('/admin/users/{userId}/violations', [UserAccountController::class, 'violations'])->whereNumber('userId');
            Route::post('/admin/users/{userId}/violations', [UserAccountController::class, 'recordViolation'])->whereNumber('userId')->middleware('throttle:10,1');
            Route::post('/admin/users/{userId}/deactivate', [UserAccountController::class, 'deactivate'])->whereNumber('userId')->middleware('throttle:10,1');
            Route::post('/admin/users/{userId}/reactivate', [UserAccountController::class, 'reactivate'])->whereNumber('userId')->middleware('throttle:10,1');
            Route::get('/admin/orders', [AdminOverviewController::class, 'orders']);
            Route::get('/admin/orders/{order}', [AdminOverviewController::class, 'orderDetails']);
            Route::post('/admin/orders/{order}/reconciliation', [AdminOverviewController::class, 'correctPrematureCompletion'])->middleware('throttle:10,1');
            Route::get('/admin/deliveries', [AdminOverviewController::class, 'deliveries']);
            Route::get('/admin/deliveries/{delivery}', [AdminOverviewController::class, 'deliveryDetails']);
            Route::get('/admin/cod/remittances', [CodRemittanceController::class, 'adminRemittances']);
            Route::get('/admin/cod/summary', [CodRemittanceController::class, 'adminSummary']);
            Route::get('/admin/seller-cash-collections', [AdminOverviewController::class, 'sellerCashCollections']);
            Route::post('/admin/cod/remittances/{remittance}/reconcile', [CodRemittanceController::class, 'reconcile'])->middleware('throttle:20,1');
            Route::get('/admin/cod/receiving-methods', [CodReceivingMethodController::class, 'adminIndex']);
            Route::post('/admin/cod/receiving-methods', [CodReceivingMethodController::class, 'store'])->middleware('throttle:10,1');
            Route::put('/admin/cod/receiving-methods/{method}', [CodReceivingMethodController::class, 'update'])->middleware('throttle:10,1');
            Route::post('/admin/cod/receiving-methods/{method}/verify', [CodReceivingMethodController::class, 'verify'])->middleware('throttle:10,1');
            Route::post('/admin/cod/receiving-methods/{method}/deactivate', [CodReceivingMethodController::class, 'deactivate'])->middleware('throttle:10,1');
            Route::post('/admin/cod/receiving-methods/{method}/enable', [CodReceivingMethodController::class, 'enable'])->middleware('throttle:10,1');
            Route::get('/admin/seller-payouts', [CodRemittanceController::class, 'adminPayouts']);
            Route::get('/admin/rider-payouts', [RiderPayoutController::class, 'adminPayouts']);
            Route::post('/admin/rider-payouts', [RiderPayoutController::class, 'createPayout'])->middleware('throttle:10,1');
            Route::post('/admin/rider-payouts/{payout}/status', [RiderPayoutController::class, 'updatePayoutStatus'])->middleware('throttle:10,1');
            Route::post('/admin/rider-payouts/{payout}/manual-confirm', [RiderPayoutController::class, 'confirmManualTransfer'])->middleware('throttle:5,1');
            Route::get('/admin/rider-earnings', [RiderPayoutController::class, 'adminEarnings']);
            Route::post('/admin/rider-earnings/{earning}/adjustment', [RiderPayoutController::class, 'adjustEarning'])->middleware('throttle:10,1');
            Route::post('/admin/rider-earnings/{earning}/review', [RiderPayoutController::class, 'reviewEarning'])->middleware('throttle:10,1');
            Route::get('/admin/rider-payout-destinations', [RiderPayoutController::class, 'adminDestinations']);
            Route::post('/admin/rider-payout-destinations/{destination}/verify', [RiderPayoutController::class, 'verifyDestination'])->middleware('throttle:10,1');
            Route::get('/admin/rider-payout-methods', [RiderPayoutController::class, 'adminMethods']);
            Route::post('/admin/rider-payout-methods', [RiderPayoutController::class, 'configureMethod'])->middleware('throttle:10,1');
            Route::post('/admin/rider-payout-methods/{method}/verify', [RiderPayoutController::class, 'verifyMethod'])->middleware('throttle:10,1');
            Route::get('/rider-payouts/{payout}/receipt', [RiderPayoutController::class, 'receipt'])->middleware('throttle:30,1')->name('rider-payouts.receipt');
            Route::post('/admin/orders/{order}/seller-payout', [CodRemittanceController::class, 'payout'])->middleware('throttle:10,1');
            Route::post('/admin/seller-payouts/{payout}/manual-confirm', [CodRemittanceController::class, 'confirmManualPayout'])->middleware('throttle:10,1');
            Route::post('/admin/seller-payouts/{payout}/status', [CodRemittanceController::class, 'updatePayoutStatus'])->middleware('throttle:10,1');
            Route::get('/seller-payouts/{payout}/receipt', [CodRemittanceController::class, 'payoutReceipt'])->middleware('throttle:30,1')->name('seller-payouts.receipt');
            Route::get('/admin/seller-payout-destinations', [SellerPayoutDestinationController::class, 'adminIndex']);
            Route::post('/admin/seller-payout-destinations/{destination}/verify', [SellerPayoutDestinationController::class, 'verify'])->middleware('throttle:10,1');
            Route::post('/admin/seller-payout-destinations/{destination}/reject', [SellerPayoutDestinationController::class, 'reject'])->middleware('throttle:10,1');
            Route::get('/admin/seller-payout-policies', [SellerPayoutPolicyController::class, 'adminIndex']);
            Route::post('/admin/seller-payout-policies', [SellerPayoutPolicyController::class, 'store'])->middleware('throttle:10,1');
            Route::post('/admin/seller-payout-policies/{basePolicy}/amendments', [SellerPayoutPolicyController::class, 'createAmendment'])->middleware('throttle:10,1');
            Route::post('/admin/seller-payout-policies/{policy}/draft', [SellerPayoutPolicyController::class, 'update'])->middleware('throttle:10,1');
            Route::post('/admin/seller-payout-policies/{policy}/approve', [SellerPayoutPolicyController::class, 'approve'])->middleware('throttle:10,1');
            Route::post('/admin/seller-payout-policies/{policy}/publish', [SellerPayoutPolicyController::class, 'publish'])->middleware('throttle:10,1');
            Route::get('/admin/seller-payout-policies/{policy}/document', [SellerPayoutPolicyController::class, 'document'])->name('admin-seller-payout-policies.document');
            Route::get('/admin/categories', [AdminOverviewController::class, 'categories']);
            Route::get('/admin/security/login-history', [AdminOverviewController::class, 'loginHistory']);
            Route::get('/admin/audit-logs', [AdminOverviewController::class, 'auditLogs']);
            Route::get('/admin/audit-logs/{auditLog}', [AdminOverviewController::class, 'auditLog']);
            Route::post('/admin/audit-logs/report', [AdminOverviewController::class, 'recordAuditReport']);
            Route::post('/admin/reports/export-audit', [AdminOverviewController::class, 'recordAdminExport']);
            Route::get('/admin/settings', [AdminSettingsController::class, 'show']);
            Route::get('/admin/settings/categories', [AdminSettingsController::class, 'categories']);
            Route::get('/admin/settings/history', [AdminSettingsController::class, 'history']);
            Route::get('/admin/settings/email-delivery', [AdminEmailDeliveryController::class, 'status']);
            Route::post('/admin/settings/email-delivery/test', [AdminEmailDeliveryController::class, 'sendTest'])->middleware('throttle:3,1');
            Route::get('/admin/settings/tiers', [AdminSettingsController::class, 'tiers']);
            Route::post('/admin/settings/tiers', [AdminSettingsController::class, 'storeTier']);
            Route::put('/admin/settings/tiers/{tier}', [AdminSettingsController::class, 'updateTier']);
            Route::delete('/admin/settings/tiers/{tier}', [AdminSettingsController::class, 'destroyTier']);
            Route::get('/admin/settings/{key}', [AdminSettingsController::class, 'key']);
            Route::put('/admin/settings/{key}', [AdminSettingsController::class, 'updateKey']);
            Route::put('/admin/settings', [AdminSettingsController::class, 'update']);
            Route::get('/admin/settings', [AdminSettingsController::class, 'show']);
            Route::put('/admin/settings', [AdminSettingsController::class, 'update']);
            Route::middleware('throttle:interests')->group(function (): void {
                Route::post('/listings/{listing}/interest', [InterestController::class, 'toggle']);
            });
            Route::get('/buyer/interests', [InterestController::class, 'mine']);
            Route::get('/seller/interests', [InterestController::class, 'sellerAnalytics']);
            Route::patch('/seller/interests/{interest}', [InterestController::class, 'updateStatus']);

            Route::get('/cart', [CartController::class, 'index']);
            Route::post('/cart/items', [CartController::class, 'addItem']);
            Route::patch('/cart/items/{cartItem}', [CartController::class, 'updateItem']);
            Route::delete('/cart/items/{cartItem}', [CartController::class, 'removeItem']);
            Route::post('/checkout', [CheckoutController::class, 'store']);
            Route::post('/checkout/quote', [CheckoutController::class, 'quote']);
            Route::get('/orders', [OrderController::class, 'index']);
            Route::get('/orders/{order}/chat-context', [OrderController::class, 'chatContext']);
            Route::get('/orders/{order}', [OrderController::class, 'show']);
            Route::get('/orders/{order}/payment-qr', [OrderPaymentController::class, 'qr'])
                ->middleware('throttle:30,1')
                ->name('orders.payment-qr');
            Route::post('/orders/{order}/payment-proofs', [OrderPaymentController::class, 'submitProof'])->middleware('throttle:10,1');
            Route::get('/orders/{order}/payment-proofs/{proof}', [OrderPaymentController::class, 'proofFile'])
                ->middleware('throttle:30,1')
                ->name('orders.payment-proof');
            Route::post('/orders/{order}/payment-proofs/{proof}/approve', [OrderPaymentController::class, 'approveProof'])->middleware('throttle:10,1');
            Route::post('/orders/{order}/payment-proofs/{proof}/reject', [OrderPaymentController::class, 'rejectProof'])->middleware('throttle:10,1');
            Route::get('/orders/{order}/fulfillment-proof', [OrderController::class, 'fulfillmentProof'])->middleware('throttle:30,1')->name('orders.fulfillment-proof');
            Route::post('/orders/{order}/seller-delivery/start', [OrderController::class, 'startSellerDelivery'])->middleware('throttle:10,1');
            Route::post('/orders/{order}/seller-pickup/handover', [OrderController::class, 'handOverPickup'])->middleware('throttle:10,1');
            Route::post('/orders/{order}/seller-delivery/proof', [OrderController::class, 'submitSellerDeliveryProof'])->middleware('throttle:10,1');
            Route::post('/orders/{order}/confirm-receipt', [OrderController::class, 'confirmBuyerReceipt'])->middleware('throttle:10,1');
            Route::post('/orders/{order}/request-update', [OrderController::class, 'requestUpdate'])->middleware('throttle:3,1');
            Route::post('/orders/{order}/delivery-code', [DeliveryTrackingController::class, 'issueCode'])->middleware('throttle:10,1');
            Route::patch('/orders/{order}/status', [OrderController::class, 'updateStatus']);
            Route::get('/notifications', [NotificationController::class, 'index']);
            Route::post('/notifications/push-subscriptions', [PushSubscriptionController::class, 'store'])->middleware('throttle:10,1');
            Route::delete('/notifications/push-subscriptions', [PushSubscriptionController::class, 'destroy'])->middleware('throttle:10,1');
            Route::post('/notifications/{notificationId}/read', [NotificationController::class, 'markAsRead']);
            Route::post('/notifications/read', [NotificationController::class, 'markAllAsRead']);

            Route::post('/deliveries/assign', [DeliveryController::class, 'assign']);
            Route::post('/deliveries/{delivery}/location', [DeliveryTrackingController::class, 'updateLocation'])->middleware(EnsureApprovedRider::class);
            Route::get('/deliveries/{delivery}/tracking', [DeliveryTrackingController::class, 'tracking']);
            Route::get('/deliveries/{delivery}/proof', [DeliveryTrackingController::class, 'proof'])->middleware('throttle:30,1')->name('deliveries.proof');
            Route::post('/deliveries/{delivery}/pickup-verify', [DeliveryTrackingController::class, 'verifyPickup'])->middleware(EnsureApprovedRider::class);
            Route::post('/deliveries/{delivery}/delivery-verify', [DeliveryTrackingController::class, 'verifyDropoff'])->middleware(['throttle:10,1', EnsureApprovedRider::class]);
            Route::post('/deliveries/{delivery}/cod-collection', [CodRemittanceController::class, 'collect'])->middleware(['throttle:10,1', EnsureApprovedRider::class]);
            Route::get('/cod/collections/{collection}/proof', [CodRemittanceController::class, 'collectionProof'])->middleware('throttle:30,1')->name('cod-collections.proof');
            Route::get('/cod/remittances/{remittance}/proof', [CodRemittanceController::class, 'remittanceProof'])->middleware('throttle:30,1')->name('cod-remittances.proof');
            Route::get('/cod/receiving-methods/{method}/qr', [CodReceivingMethodController::class, 'qr'])->middleware('throttle:30,1')->name('cod-receiving-methods.qr');
            Route::post('/deliveries/{delivery}/proof', [DeliveryTrackingController::class, 'recordProof'])->middleware(['throttle:10,1', EnsureApprovedRider::class]);
            Route::post('/admin/deliveries/{delivery}/proof-correction', [DeliveryTrackingController::class, 'correctProof'])->middleware('throttle:5,1');
            Route::post('/riders/location', [RiderController::class, 'updateLocation'])->middleware(EnsureApprovedRider::class);
            Route::get('/riders/settings', [RiderController::class, 'preferences'])->middleware(EnsureApprovedRider::class);
            Route::put('/riders/settings', [RiderController::class, 'updatePreferences'])->middleware(EnsureApprovedRider::class);
            Route::get('/riders/deliveries', [RiderController::class, 'deliveries'])->middleware(EnsureApprovedRider::class);
            Route::get('/riders/cod/collections', [CodRemittanceController::class, 'riderCollections'])->middleware(EnsureApprovedRider::class);
            Route::get('/riders/cod/remittances', [CodRemittanceController::class, 'riderRemittances'])->middleware(EnsureApprovedRider::class);
            Route::get('/riders/cod/receiving-methods', [CodReceivingMethodController::class, 'riderIndex'])->middleware(EnsureApprovedRider::class);
            Route::post('/riders/cod/remittances', [CodRemittanceController::class, 'submit'])->middleware(['throttle:10,1', EnsureApprovedRider::class]);
            Route::get('/riders/offers', [RiderController::class, 'offers'])->middleware(EnsureApprovedRider::class);
            Route::post('/riders/offers/{offer}/accept', [RiderController::class, 'acceptOffer'])->middleware(['throttle:10,1', EnsureApprovedRider::class]);
            Route::post('/riders/offers/{offer}/decline', [RiderController::class, 'declineOffer'])->middleware(['throttle:10,1', EnsureApprovedRider::class]);

            Route::get('/dashboard/seller', SellerDashboardController::class);
            Route::get('/dashboard/buyer', BuyerDashboardController::class);
            Route::get('/dashboard/rider', RiderDashboardController::class)->middleware(EnsureApprovedRider::class);
            Route::get('/dashboard/admin', AdminDashboardController::class);
            Route::get('/analytics', [AnalyticsController::class, 'index']);
            Route::get('/buyer/reviews', [BuyerReviewController::class, 'index']);
            Route::post('/buyer/reviews/{review}/reports', [BuyerReviewController::class, 'report'])->middleware('throttle:10,1');
            Route::get('/buyer/reviews/{review}/media/{media}', [BuyerReviewController::class, 'privateMedia'])->name('buyer.review-media');
            Route::get('/buyer/addresses', [BuyerAddressController::class, 'index']);
            Route::post('/buyer/addresses', [BuyerAddressController::class, 'store']);
            Route::put('/buyer/addresses/{address}', [BuyerAddressController::class, 'update']);
            Route::delete('/buyer/addresses/{address}', [BuyerAddressController::class, 'destroy']);
            Route::post('/listings/delivery-estimates', [ListingController::class, 'deliveryEstimates'])->middleware('throttle:20,1');
            Route::post('/orders/{order}/review', [BuyerReviewController::class, 'store']);
            Route::get('/buyer/complaints', [BuyerComplaintController::class, 'index']);
            Route::post('/orders/{order}/complaint', [BuyerComplaintController::class, 'store']);
            Route::post('/orders/{order}/return-refund', [BuyerComplaintController::class, 'storeReturnRequest']);
            Route::post('/cases/{complaint}/messages', [BuyerComplaintController::class, 'sendMessage']);
            Route::get('/cases/media/{media}', [BuyerComplaintController::class, 'media'])->name('case-media.show');
            Route::get('/seller/reviews', [SellerReviewController::class, 'index']);
            Route::post('/seller/reviews/{review}/reports', [SellerReviewController::class, 'report'])->middleware('throttle:10,1');
            Route::get('/seller/payouts', [CodRemittanceController::class, 'sellerPayouts']);
            Route::get('/seller/payout-policy', [SellerPayoutPolicyController::class, 'sellerCurrent']);
            Route::post('/seller/payout-policy/{policy}/acknowledge', [SellerPayoutPolicyController::class, 'acknowledge'])->middleware('throttle:10,1');
            Route::get('/seller/payout-policy/{policy}/document', [SellerPayoutPolicyController::class, 'document'])->name('seller-payout-policies.document');
            Route::get('/seller/payout-destination', [SellerPayoutDestinationController::class, 'show']);
            Route::put('/seller/payout-destination', [SellerPayoutDestinationController::class, 'save'])->middleware('throttle:5,1');
            Route::get('/seller/complaints', [SellerComplaintController::class, 'index']);
            Route::get('/admin/reviews/reports', [ReviewModerationController::class, 'index']);
            Route::get('/admin/review-reports/{report}/media/{media}', [ReviewModerationController::class, 'privateReportMedia'])->name('admin.review-report-media');
            Route::patch('/admin/reviews/{review}/moderation', [ReviewModerationController::class, 'moderate']);
            Route::get('/admin/complaints', [AdminComplaintController::class, 'index']);
            Route::patch('/admin/complaints/{complaint}', [AdminComplaintController::class, 'update']);
            Route::post('/admin/complaints/{complaint}/refund-approval', [AdminComplaintController::class, 'approveRefund']);
            Route::post('/admin/complaints/{complaint}/return-received', [AdminComplaintController::class, 'markReturnReceived']);
            Route::post('/admin/complaints/{complaint}/manual-refund', [AdminComplaintController::class, 'recordManualRefund']);
            Route::post('/admin/complaints/{complaint}/manual-payout', [AdminComplaintController::class, 'recordManualRefund']);
            Route::get('/cases/{complaint}/payout-evidence', [AdminComplaintController::class, 'payoutEvidence'])->name('case-payout-evidence.show');
            Route::get('/reports/{type}', [ReportController::class, 'index'])
                ->whereIn('type', ['sales', 'transactions', 'listings', 'users', 'sellers', 'buyers', 'riders', 'categories', 'deliveries', 'complaints']);
            Route::get('/chat/recipients', [ChatController::class, 'recipients'])->middleware('throttle:chat-search');
            Route::post('/chat/direct-conversations', [ChatController::class, 'startDirect'])->middleware('throttle:chat');
            Route::get('/chat/ai-conversation', [ChatController::class, 'aiConversation']);
            Route::get('/chat/conversations', [ChatController::class, 'index']);
            Route::post('/chat/conversations/{conversation}/messages', [ChatController::class, 'sendDirect'])
                ->whereNumber('conversation')
                ->middleware('throttle:chat');
            Route::patch('/chat/conversations/{conversation}/product-ai', [ChatController::class, 'setProductChatAiMode'])->whereNumber('conversation');
            Route::get('/chat/conversations/{conversation}', [ChatController::class, 'show'])->whereNumber('conversation');
            Route::delete('/chat/conversations/{conversation}', [ChatController::class, 'destroy'])->whereNumber('conversation');
            Route::patch('/chat/conversations/{conversation}/report-context', [ChatController::class, 'clearReportContext'])->whereNumber('conversation');
            Route::post('/chat/messages', [ChatController::class, 'send'])->middleware('throttle:chat');
        });
    });
});

Route::middleware(MaintenanceMode::class)->get('/user', function (Request $request) {
    return $request->user();
})->middleware('auth:sanctum');
