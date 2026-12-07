<?php

namespace App\Http\Controllers\Api;

use App\Enums\DeliveryStatus;
use App\Enums\ListingStatus;
use App\Enums\OrderStatus;
use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Cart;
use App\Models\CartItem;
use App\Models\Delivery;
use App\Models\LivestockListing;
use App\Models\Order;
use App\Models\OrderFulfillment;
use App\Models\OrderItem;
use App\Models\OrderStatusHistory;
use App\Models\SellerProfile;
use App\Notifications\OrderStatusChangedNotification;
use App\Services\DeliveryDistanceService;
use App\Services\OrderReferenceGenerator;
use App\Services\PromotionPricingService;
use App\Services\RiderAssignmentService;
use App\Services\SellerDeliveryPricingService;
use App\Services\SystemSettingsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class CheckoutController extends Controller
{
    public function quote(
        Request $request,
        SystemSettingsService $settings,
        PromotionPricingService $promotionPricing,
        DeliveryDistanceService $deliveryDistanceService,
        SellerDeliveryPricingService $sellerDeliveryPricing,
    ): JsonResponse {
        abort_unless($request->user()?->role === Role::BUYER, 403);

        $data = $request->validate([
            'listing_id' => ['nullable', 'integer', 'exists:livestock_listings,id'],
            'quantity' => ['required_with:listing_id', 'integer', 'min:1'],
            'items' => ['sometimes', 'array', 'min:1'],
            'items.*.cart_item_id' => ['required_with:items', 'integer', 'distinct'],
            'items.*.quantity' => ['required_with:items', 'integer', 'min:1'],
            'seller_vouchers' => ['sometimes', 'array', 'max:10'],
            'seller_vouchers.*.seller_id' => ['required', 'integer', 'distinct', 'exists:users,id'],
            'seller_vouchers.*.code' => ['required', 'string', 'max:40'],
            'delivery_method' => ['required', 'in:SELF_PICKUP,SELLER_DELIVERY,STANDARD_DELIVERY'],
            'payment_method' => ['sometimes', 'in:COD,GCASH,QRPH'],
            'latitude' => ['required_if:delivery_method,SELLER_DELIVERY,STANDARD_DELIVERY', 'nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['required_if:delivery_method,SELLER_DELIVERY,STANDARD_DELIVERY', 'nullable', 'numeric', 'between:-180,180'],
            'shipping_address' => ['nullable', 'array'],
            'shipping_address.street_address' => ['nullable', 'string', 'max:255'],
            'shipping_address.address_line2' => ['nullable', 'string', 'max:255'],
            'shipping_address.barangay' => ['nullable', 'string', 'max:120'],
            'shipping_address.city_municipality' => ['nullable', 'string', 'max:120'],
            'shipping_address.province' => ['nullable', 'string', 'max:120'],
            'shipping_address.postal_code' => ['nullable', 'string', 'max:12'],
        ]);
        $buyerLocation = $data['shipping_address'] ?? [];
        $buyerLocation['latitude'] = $data['latitude'] ?? null;
        $buyerLocation['longitude'] = $data['longitude'] ?? null;

        if (isset($data['listing_id'])) {
            abort_if(isset($data['items']), 422, 'Choose either a single listing or cart quantities.');
            $listing = LivestockListing::query()->with('seller.sellerProfile')->findOrFail($data['listing_id']);
            $items = collect([(object) ['listing' => $listing, 'quantity' => $data['quantity']]]);
        } else {
            $cart = $request->user()->cart()->first();
            abort_if(! $cart || $cart->items()->count() === 0, 422, 'Your cart is empty.');
            $items = $this->cartItemsWithSelectedQuantities($cart, $data['items'] ?? null);
        }

        $subtotalCents = 0;
        $deliveryFeeCents = 0;
        $otherFeesCents = 0;
        $distances = [];
        $distanceMethods = [];
        $deliveryQuoteSnapshots = [];
        $sellerDeliveryAvailable = true;
        $availablePaymentMethods = null;
        $availableDeliveryMethods = null;
        $deliveryMethodAvailable = true;
        $supportedPaymentMethods = $this->supportedPaymentMethods();
        $discountCents = 0;
        $voucherCodes = collect($data['seller_vouchers'] ?? [])->keyBy(fn (array $voucher): int => (int) $voucher['seller_id']);
        $cartSellerIds = $items->pluck('listing.seller_id')->map(fn ($id): int => (int) $id)->unique()->all();
        foreach ($voucherCodes->keys() as $sellerId) {
            abort_unless(in_array((int) $sellerId, $cartSellerIds, true), 422, 'A voucher was provided for a seller not included in this checkout.');
        }

        foreach ($items->groupBy(fn ($item) => $item->listing->seller_id) as $sellerId => $sellerItems) {
            $sellerSubtotalCents = 0;
            foreach ($sellerItems as $item) {
                $listing = $item->listing;
                abort_unless($listing->status === ListingStatus::ACTIVE, 409);
                abort_unless($listing->isPubliclyVisible(), 409, 'This listing is no longer available.');
                abort_unless($listing->seller?->canAcceptOrders(), 409, 'This seller is temporarily not accepting new orders.');
                abort_if($item->quantity > $listing->quantity, 422, 'The requested quantity is no longer available.');
                $price = $promotionPricing->unitPrice($listing);
                $sellerSubtotalCents = PromotionPricingService::addCents(
                    $sellerSubtotalCents,
                    PromotionPricingService::multiplyCents(PromotionPricingService::toCents($price), $item->quantity),
                );
            }
            $subtotalCents = PromotionPricingService::addCents($subtotalCents, $sellerSubtotalCents);
            if ($voucherCodes->has((int) $sellerId)) {
                $voucher = $this->checkoutVoucher(
                    (int) $sellerId,
                    (int) $request->user()->id,
                    (string) $voucherCodes->get((int) $sellerId)['code'],
                    $sellerSubtotalCents,
                    false,
                );
                $discountCents = PromotionPricingService::addCents($discountCents, $voucher['discount_cents']);
            }
            $sellerFeeCents = PromotionPricingService::percentageOfCents(
                $sellerSubtotalCents,
                $settings->getDecimal('seller_fee_rate'),
            );
            abort_if($discountCents >= $sellerSubtotalCents - $sellerFeeCents, 422, 'This voucher would leave no positive seller proceeds.');
            $sellerSubtotal = $sellerSubtotalCents / 100;
            $profile = $sellerItems->first()->listing->seller?->sellerProfile;
            $fulfillmentMode = $profile?->fulfillment_mode ?? 'BOTH';
            $sellerDeliveryMethods = [];
            if ($fulfillmentMode !== 'DELIVERY_ONLY') {
                $sellerDeliveryMethods[] = 'SELF_PICKUP';
            }
            if ($fulfillmentMode !== 'PICKUP_ONLY') {
                $sellerDeliveryMethods[] = 'STANDARD_DELIVERY';
                if ($profile?->seller_delivery_enabled) {
                    $sellerDeliveryMethods[] = 'SELLER_DELIVERY';
                }
            }
            $availableDeliveryMethods = $availableDeliveryMethods === null
                ? $sellerDeliveryMethods
                : array_values(array_intersect($availableDeliveryMethods, $sellerDeliveryMethods));
            $sellerMethodAvailable = in_array($data['delivery_method'], $sellerDeliveryMethods, true);
            $deliveryMethodAvailable = $deliveryMethodAvailable && $sellerMethodAvailable;
            $sellerDeliveryAvailable = $sellerDeliveryAvailable
                && (bool) $profile?->seller_delivery_enabled
                && $fulfillmentMode !== 'PICKUP_ONLY';
            $sellerPaymentMethods = array_values(array_intersect(
                $profile?->seller_payment_methods ?? ['COD'],
                $supportedPaymentMethods,
            ));
            $sellerPaymentMethods = array_values(array_filter(
                $sellerPaymentMethods,
                fn (string $method): bool => $method === 'COD'
                    || filled($method === 'GCASH' ? $profile?->gcash_qr_path : ($method === 'QRPH' ? $profile?->qrph_qr_path : null)),
            ));
            $sellerPaymentMethods = array_values(array_unique(['COD', ...$sellerPaymentMethods]));
            $availablePaymentMethods = $availablePaymentMethods === null
                ? $sellerPaymentMethods
                : array_values(array_intersect($availablePaymentMethods, $sellerPaymentMethods));

            if ($data['delivery_method'] !== 'SELF_PICKUP' && $sellerMethodAvailable) {
                $location = $this->sellerLocationSnapshot($profile, $sellerItems);
                $distanceResult = $deliveryDistanceService->calculate($location, $buyerLocation);
                $distance = $distanceResult['distance_km'];
                $maxDistance = $settings->getDecimal('delivery_distance_limit_km');
                abort_if($maxDistance > 0 && $distance > $maxDistance, 422, 'The requested delivery distance exceeds the configured delivery limit.');
                $distances[(string) $sellerId] = $distance;
                $distanceMethods[(string) $sellerId] = $distanceResult['method'];
                $sellerDeliveryFee = $data['delivery_method'] === 'SELLER_DELIVERY'
                    ? $sellerDeliveryPricing->quote($profile, $buyerLocation, $distance, $sellerSubtotal, $settings)
                    : $settings->deliveryFee($distance, $sellerSubtotal);
                $sellerDeliveryFeeCents = PromotionPricingService::toCents($sellerDeliveryFee);
                $deliveryFeeCents = PromotionPricingService::addCents($deliveryFeeCents, $sellerDeliveryFeeCents);
                $deliveryQuoteSnapshots[(string) $sellerId] = [
                    'seller_location' => $location,
                    'subtotal_cents' => $sellerSubtotalCents,
                    'distance_km' => round($distance, 2),
                    'distance_method' => $distanceResult['method'],
                    'delivery_fee_cents' => $sellerDeliveryFeeCents,
                ];
            }
            $platformRate = $settings->getDecimal('platform_service_fee_rate') ?: $settings->getDecimal('platform_fee_percent');
            $combinedRate = (
                $platformRate
                + $settings->getDecimal('transaction_fee_rate')
                + $settings->getDecimal('payment_processing_fee_rate')
                + $settings->getDecimal('buyer_service_fee_rate')
            );
            $sellerFeesCents = PromotionPricingService::percentageOfCents($sellerSubtotalCents, $combinedRate);
            $processingFeeCents = PromotionPricingService::toCents($settings->getDecimal('order_processing_fee'));
            $otherFeesCents = PromotionPricingService::addCents(
                $otherFeesCents,
                PromotionPricingService::addCents($sellerFeesCents, $processingFeeCents),
            );
        }

        $totalCents = PromotionPricingService::addCents(
            PromotionPricingService::addCents($subtotalCents, $deliveryFeeCents),
            $otherFeesCents,
        ) - $discountCents;
        abort_if($totalCents < 1, 422, 'The voucher cannot reduce the order total to zero.');

        return response()->json([
            'subtotal' => PromotionPricingService::fromCents($subtotalCents),
            'shipping' => PromotionPricingService::fromCents($deliveryFeeCents),
            'fees' => PromotionPricingService::fromCents($otherFeesCents),
            'discount' => PromotionPricingService::fromCents($discountCents),
            'total' => PromotionPricingService::fromCents($totalCents),
            'delivery_distances_km' => $distances,
            'delivery_distance_methods' => $distanceMethods,
            'seller_delivery_available' => $sellerDeliveryAvailable,
            'available_payment_methods' => $availablePaymentMethods ?? $supportedPaymentMethods,
            'available_delivery_methods' => $availableDeliveryMethods ?? [],
            'delivery_method_available' => $deliveryMethodAvailable,
            'delivery_quote_token' => $data['delivery_method'] === 'SELF_PICKUP' || ! $deliveryMethodAvailable
                ? null
                : $this->deliveryQuoteToken($data['delivery_method'], $buyerLocation, $deliveryQuoteSnapshots),
        ]);
    }

    public function store(
        Request $request,
        SystemSettingsService $settings,
        OrderReferenceGenerator $referenceGenerator,
        PromotionPricingService $promotionPricing,
        DeliveryDistanceService $deliveryDistanceService,
        SellerDeliveryPricingService $sellerDeliveryPricing,
    ): JsonResponse {
        abort_unless($request->user()?->role === Role::BUYER, 403);

        $data = $request->validate([
            'listing_id' => ['nullable', 'integer', 'exists:livestock_listings,id'],
            'quantity' => ['required_with:listing_id', 'integer', 'min:1'],
            'items' => ['sometimes', 'array', 'min:1'],
            'items.*.cart_item_id' => ['required_with:items', 'integer', 'distinct'],
            'items.*.quantity' => ['required_with:items', 'integer', 'min:1'],
            'seller_vouchers' => ['sometimes', 'array', 'max:10'],
            'seller_vouchers.*.seller_id' => ['required', 'integer', 'distinct', 'exists:users,id'],
            'seller_vouchers.*.code' => ['required', 'string', 'max:40'],
            'delivery_method' => ['sometimes', 'in:SELF_PICKUP,SELLER_DELIVERY,STANDARD_DELIVERY'],
            'payment_method' => ['sometimes', 'in:COD,GCASH,QRPH'],
            'idempotency_key' => ['sometimes', 'string', 'min:16', 'max:100', 'regex:/\A[A-Za-z0-9._:-]+\z/'],
            'delivery_quote_token' => ['nullable', 'string', 'size:64'],
            'buyer_address_id' => ['nullable', 'integer'],
            'buyer_contact' => ['nullable', 'array'],
            'buyer_contact.recipient_name' => ['nullable', 'string', 'max:120'],
            'buyer_contact.phone_number' => ['nullable', 'string', 'max:30'],
            'shipping_address' => ['nullable', 'array'],
            'shipping_address.recipient_name' => ['required_with:shipping_address', 'string', 'max:120'],
            'shipping_address.phone_number' => ['required_with:shipping_address', 'string', 'max:30'],
            'shipping_address.province' => ['required_with:shipping_address', 'string', 'max:120'],
            'shipping_address.city_municipality' => ['required_with:shipping_address', 'string', 'max:120'],
            'shipping_address.barangay' => ['required_with:shipping_address', 'string', 'max:120'],
            'shipping_address.postal_code' => ['required_with:shipping_address', 'string', 'max:12'],
            'shipping_address.street_address' => ['required_with:shipping_address', 'string', 'max:255'],
            'shipping_address.delivery_notes' => ['nullable', 'string', 'max:1000'],
            'shipping_address.address_line2' => ['nullable', 'string', 'max:255'],
            'shipping_address.latitude' => ['required_with:shipping_address', 'numeric', 'between:-90,90'],
            'shipping_address.longitude' => ['required_with:shipping_address', 'numeric', 'between:-180,180'],
            'buyer_location' => ['nullable', 'array'],
            'buyer_location.recipient_name' => ['nullable', 'string', 'max:120'],
            'buyer_location.phone_number' => ['nullable', 'string', 'max:30'],
            'buyer_location.province' => ['nullable', 'string', 'max:120'],
            'buyer_location.city_municipality' => ['nullable', 'string', 'max:120'],
            'buyer_location.barangay' => ['nullable', 'string', 'max:120'],
            'buyer_location.postal_code' => ['nullable', 'string', 'max:12'],
            'buyer_location.street_address' => ['nullable', 'string', 'max:255'],
            'buyer_location.address_line2' => ['nullable', 'string', 'max:255'],
            'buyer_location.latitude' => ['required_with:buyer_location', 'numeric', 'between:-90,90'],
            'buyer_location.longitude' => ['required_with:buyer_location', 'numeric', 'between:-180,180'],
        ]);
        $idempotencyKey = $data['idempotency_key'] ?? null;
        if (blank($idempotencyKey)) {
            throw ValidationException::withMessages([
                'idempotency_key' => ['A unique checkout request key is required.'],
            ]);
        }
        $requestHash = $this->checkoutRequestFingerprint($data);
        $completedReplay = $this->completedCheckoutReplay((int) $request->user()->id, $idempotencyKey, $requestHash);
        if ($completedReplay) {
            return $completedReplay;
        }

        $deliveryMethod = $data['delivery_method'] ?? 'SELF_PICKUP';
        $paymentMethod = $data['payment_method'] ?? 'COD';
        $shippingAddress = null;
        if ($deliveryMethod !== 'SELF_PICKUP') {
            if (! empty($data['buyer_address_id'])) {
                $address = $request->user()->buyerAddresses()->whereKey($data['buyer_address_id'])->firstOrFail();
                $shippingAddress = $address->only([
                    'label', 'recipient_name', 'phone_number', 'province', 'city_municipality',
                    'postal_code', 'street_address', 'address_line2', 'delivery_notes', 'latitude', 'longitude',
                ]);
                $shippingAddress['barangay'] = $address->barangay ?? '';
            } else {
                abort_if(empty($data['shipping_address']), 422, 'Enter a delivery address and pin your location before continuing.');
                $shippingAddress = $data['shipping_address'];
            }
        } else {
            $buyerContact = $data['buyer_contact'] ?? [];
            $shippingAddress = [
                'recipient_name' => $buyerContact['recipient_name'] ?? $request->user()->name,
                'phone_number' => $buyerContact['phone_number'] ?? $request->user()->phone_number,
            ];
        }
        $cart = null;
        if (isset($data['listing_id'])) {
            abort_if(isset($data['items']), 422, 'Choose either a single listing or cart quantities.');
            $listing = LivestockListing::query()->findOrFail($data['listing_id']);
            $item = new CartItem(['listing_id' => $listing->id, 'quantity' => $data['quantity']]);
            $item->setRelation('listing', $listing);
            $items = collect([$item]);
        } else {
            $cart = $request->user()->cart()->first();
            if (! $cart || $cart->items()->count() === 0) {
                $completedReplay = $this->completedCheckoutReplay((int) $request->user()->id, $idempotencyKey, $requestHash);
                if ($completedReplay) {
                    return $completedReplay;
                }
            }
            abort_if(! $cart || $cart->items()->count() === 0, 422, 'Your cart is empty.');
            $items = $this->cartItemsWithSelectedQuantities($cart, $data['items'] ?? null);
        }
        abort_if($items->count() > $settings->getInt('maximum_items_per_order'), 422, 'This order exceeds the maximum number of livestock listings.');
        $voucherCodes = collect($data['seller_vouchers'] ?? [])->keyBy(fn (array $voucher): int => (int) $voucher['seller_id']);
        $cartSellerIds = $items->pluck('listing.seller_id')->map(fn ($id): int => (int) $id)->unique()->all();
        foreach ($voucherCodes->keys() as $sellerId) {
            abort_unless(in_array((int) $sellerId, $cartSellerIds, true), 422, 'A voucher was provided for a seller not included in this checkout.');
        }

        $idempotencyRequestId = null;
        $idempotencyReplay = false;

        $orders = DB::transaction(function () use ($request, $cart, $items, $settings, $referenceGenerator, $promotionPricing, $deliveryDistanceService, $sellerDeliveryPricing, $deliveryMethod, $paymentMethod, $shippingAddress, $data, $voucherCodes, $idempotencyKey, $requestHash, &$idempotencyRequestId, &$idempotencyReplay): Collection {
            $inserted = DB::table('checkout_idempotency_requests')->insertOrIgnore([
                'buyer_id' => $request->user()->id,
                'idempotency_key' => $idempotencyKey,
                'request_hash' => $requestHash,
                'status' => 'PROCESSING',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $idempotencyRequest = DB::table('checkout_idempotency_requests')
                ->where('buyer_id', $request->user()->id)
                ->where('idempotency_key', $idempotencyKey)
                ->lockForUpdate()
                ->first();

            abort_unless($idempotencyRequest, 500, 'Checkout request could not be recorded.');
            abort_unless(hash_equals($idempotencyRequest->request_hash, $requestHash), 409, 'This checkout key was already used with different order details.');

            if ($inserted === 0) {
                abort_unless($idempotencyRequest->status === 'COMPLETED', 409, 'This checkout request is already being processed or has failed. Start a new checkout if needed.');
                $orderIds = json_decode($idempotencyRequest->order_ids ?? '[]', true, flags: JSON_THROW_ON_ERROR);
                $existingOrders = Order::query()
                    ->where('buyer_id', $request->user()->id)
                    ->whereIn('id', $orderIds)
                    ->with('items')
                    ->get();
                abort_if(count($orderIds) === 0 || $existingOrders->count() !== count($orderIds), 409, 'The previous checkout is no longer available.');
                $idempotencyReplay = true;

                return $existingOrders;
            }

            $idempotencyRequestId = (int) $idempotencyRequest->id;
            $sellerIds = $items->pluck('listing.seller_id')->unique();
            $orders = collect();
            $deliveryQuoteSnapshots = [];

            foreach ($sellerIds as $sellerId) {
                $sellerItems = $items->filter(fn (CartItem $item): bool => $item->listing->seller_id === $sellerId);
                $seller = $sellerItems->first()->listing->seller;
                abort_unless($seller, 409, 'This seller is no longer available.');
                $sellerProfile = $seller->sellerProfile()->lockForUpdate()->first();
                $seller->setRelation('sellerProfile', $sellerProfile);
                abort_unless($seller->canAcceptOrders(), 409, 'This seller is temporarily not accepting new orders.');
                $fulfillmentMode = $sellerProfile?->fulfillment_mode ?? 'BOTH';
                abort_if(
                    $deliveryMethod === 'SELF_PICKUP' && $fulfillmentMode === 'DELIVERY_ONLY',
                    422,
                    'This seller does not offer self pick-up.',
                );
                abort_if(
                    $deliveryMethod !== 'SELF_PICKUP' && $fulfillmentMode === 'PICKUP_ONLY',
                    422,
                    'This seller only offers self pick-up.',
                );
                $supportedPaymentMethods = $this->supportedPaymentMethods();
                $sellerPaymentMethods = $sellerProfile?->seller_payment_methods ?? ['COD'];
                $sellerPaymentMethods = array_values(array_intersect($sellerPaymentMethods, $supportedPaymentMethods));
                $sellerPaymentMethods = array_values(array_filter(
                    $sellerPaymentMethods,
                    fn (string $method): bool => $method === 'COD'
                        || filled($method === 'GCASH' ? $sellerProfile?->gcash_qr_path : ($method === 'QRPH' ? $sellerProfile?->qrph_qr_path : null)),
                ));
                $sellerPaymentMethods = array_values(array_unique(['COD', ...$sellerPaymentMethods]));
                abort_unless(
                    in_array($paymentMethod, $sellerPaymentMethods, true)
                        && in_array($paymentMethod, $supportedPaymentMethods, true),
                    422,
                    'The selected payment method is not enabled for every seller in this order.',
                );
                $subtotalCents = 0;

                foreach ($sellerItems as $item) {
                    $listing = LivestockListing::query()->lockForUpdate()->findOrFail($item->listing_id);
                    abort_unless($listing->status === ListingStatus::ACTIVE, 409);
                    abort_unless($listing->isPubliclyVisible(), 409, 'This listing is no longer available.');
                    abort_unless($listing->seller?->canAcceptOrders(), 409, 'This seller is temporarily not accepting new orders.');
                    abort_if($item->quantity > $listing->quantity, 422, 'The requested quantity is no longer available.');
                    $item->setRelation('listing', $listing);
                    $unitPrice = $promotionPricing->unitPrice($listing, true);
                    $item->setAttribute('checkout_unit_price', $unitPrice);
                    $subtotalCents = PromotionPricingService::addCents(
                        $subtotalCents,
                        PromotionPricingService::multiplyCents(PromotionPricingService::toCents($unitPrice), $item->quantity),
                    );
                    $listing->decrement('quantity', $item->quantity);
                }
                $subtotal = $subtotalCents / 100;

                $minimumOrderCents = PromotionPricingService::toCents($settings->getDecimal('minimum_order_amount'));
                $maximumOrderCents = PromotionPricingService::toCents($settings->getDecimal('maximum_order_amount'));
                abort_if($subtotalCents < $minimumOrderCents, 422, 'The order does not meet the minimum amount.');
                abort_if($maximumOrderCents > 0 && $subtotalCents > $maximumOrderCents, 422, 'The order exceeds the maximum amount.');

                $platformRate = $settings->getDecimal('platform_service_fee_rate') ?: $settings->getDecimal('platform_fee_percent');
                $transactionRate = $settings->getDecimal('transaction_fee_rate');
                $paymentRate = $settings->getDecimal('payment_processing_fee_rate');
                $buyerServiceRate = $settings->getDecimal('buyer_service_fee_rate');
                $platformFeeCents = PromotionPricingService::percentageOfCents($subtotalCents, $platformRate);
                $transactionFeeCents = PromotionPricingService::percentageOfCents($subtotalCents, $transactionRate);
                $paymentFeeCents = PromotionPricingService::percentageOfCents($subtotalCents, $paymentRate);
                $buyerServiceFeeCents = PromotionPricingService::percentageOfCents($subtotalCents, $buyerServiceRate);
                $orderProcessingFeeCents = PromotionPricingService::toCents($settings->getDecimal('order_processing_fee'));
                $deliveryDistance = null;
                $distanceMethod = null;
                $sellerProfile = SellerProfile::query()->where('user_id', $sellerId)->lockForUpdate()->first();
                abort_if(
                    $deliveryMethod === 'SELLER_DELIVERY' && ! $sellerProfile?->seller_delivery_enabled,
                    422,
                    'Seller delivery is not enabled for every seller in this order.',
                );
                $sellerLocationSnapshot = $this->sellerLocationSnapshot($sellerProfile, $sellerItems);
                $pickupCoordinates = [
                    'latitude' => $sellerLocationSnapshot['latitude'],
                    'longitude' => $sellerLocationSnapshot['longitude'],
                ];
                if ($deliveryMethod !== 'SELF_PICKUP') {
                    $distanceResult = $deliveryDistanceService->calculate($sellerLocationSnapshot, $shippingAddress ?? []);
                    $deliveryDistance = $distanceResult['distance_km'];
                    $distanceMethod = $distanceResult['method'];
                    $pickupCoordinates = $distanceResult['pickup_coordinates'];
                    $maxDistance = $settings->getDecimal('delivery_distance_limit_km');
                    abort_if($maxDistance > 0 && $deliveryDistance > $maxDistance, 422, 'The requested delivery distance exceeds the configured delivery limit.');
                }
                $deliveryFee = $deliveryDistance === null
                    ? 0
                    : ($deliveryMethod === 'SELLER_DELIVERY'
                        ? $sellerDeliveryPricing->quote($sellerProfile, $shippingAddress ?? [], $deliveryDistance, $subtotal, $settings)
                        : $settings->deliveryFee($deliveryDistance, $subtotal));
                $deliveryFeeCents = PromotionPricingService::toCents($deliveryFee);
                if ($deliveryDistance !== null) {
                    $deliveryQuoteSnapshots[(string) $sellerId] = [
                        'seller_location' => $sellerLocationSnapshot,
                        'subtotal_cents' => $subtotalCents,
                        'distance_km' => round($deliveryDistance, 2),
                        'distance_method' => $distanceMethod,
                        'delivery_fee_cents' => $deliveryFeeCents,
                    ];
                }
                $voucher = null;
                $discountCents = 0;
                if ($voucherCodes->has((int) $sellerId)) {
                    $voucher = $this->checkoutVoucher(
                        (int) $sellerId,
                        (int) $request->user()->id,
                        (string) $voucherCodes->get((int) $sellerId)['code'],
                        $subtotalCents,
                        true,
                    );
                    $discountCents = $voucher['discount_cents'];
                }
                $sellerFeeCents = PromotionPricingService::percentageOfCents($subtotalCents, $settings->getDecimal('seller_fee_rate'));
                abort_if($discountCents >= $subtotalCents - $sellerFeeCents, 422, 'This voucher would leave no positive seller proceeds.');
                $totalCents = $subtotalCents;
                foreach ([$deliveryFeeCents, $platformFeeCents, $transactionFeeCents, $paymentFeeCents, $buyerServiceFeeCents, $orderProcessingFeeCents] as $amountCents) {
                    $totalCents = PromotionPricingService::addCents($totalCents, $amountCents);
                }
                $totalCents -= $discountCents;
                abort_if($totalCents < 1, 422, 'The voucher cannot reduce the order total to zero.');

                $order = $referenceGenerator->createOrder([
                    'buyer_id' => $request->user()->id,
                    'seller_id' => $sellerId,
                    'status' => OrderStatus::PENDING_CONFIRMATION,
                    'stock_reserved_at' => now(),
                    'delivery_method' => $deliveryMethod,
                    'payment_method' => $paymentMethod,
                    'payment_status' => $paymentMethod === 'COD' ? 'UNPAID' : 'PENDING',
                    'payment_qr_path_snapshot' => match ($paymentMethod) {
                        'GCASH' => $sellerProfile?->gcash_qr_path,
                        'QRPH' => $sellerProfile?->qrph_qr_path,
                        default => null,
                    },
                    'payment_qr_mime_type_snapshot' => $paymentMethod === 'COD' ? null : 'image/webp',
                    'shipping_address' => $shippingAddress,
                    'seller_location_snapshot' => $sellerLocationSnapshot,
                    'subtotal_amount' => PromotionPricingService::fromCents($subtotalCents),
                    'delivery_fee' => PromotionPricingService::fromCents($deliveryFeeCents),
                    'platform_fee' => PromotionPricingService::fromCents($platformFeeCents),
                    'order_processing_fee' => PromotionPricingService::fromCents($orderProcessingFeeCents),
                    'transaction_fee' => PromotionPricingService::fromCents($transactionFeeCents),
                    'payment_processing_fee' => PromotionPricingService::fromCents($paymentFeeCents),
                    'buyer_service_fee' => PromotionPricingService::fromCents($buyerServiceFeeCents),
                    'seller_fee' => PromotionPricingService::fromCents($sellerFeeCents),
                    'discount_amount' => PromotionPricingService::fromCents($discountCents),
                    'delivery_distance_km' => $deliveryDistance,
                    'delivery_distance_method' => $distanceMethod,
                    'delivery_base_fee_snapshot' => number_format($settings->getDecimal('delivery_base_fee'), 2, '.', ''),
                    'delivery_rate_per_km_snapshot' => number_format($settings->getDecimal('delivery_rate_per_km'), 2, '.', ''),
                    'platform_fee_rate_snapshot' => $platformRate,
                    'total_amount' => PromotionPricingService::fromCents($totalCents),
                ], (int) $sellerId, $sellerItems->map(fn (CartItem $item): int => (int) $item->listing_id)->all());
                if ($voucher) {
                    DB::table('seller_voucher_redemptions')->insert([
                        'voucher_id' => $voucher['id'],
                        'seller_id' => (int) $sellerId,
                        'buyer_id' => (int) $request->user()->id,
                        'order_id' => $order->id,
                        'discount_amount_cents' => $discountCents,
                        'redeemed_at' => now(),
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
                $orders->push($order);

                OrderStatusHistory::create(['order_id' => $order->id, 'to_status' => OrderStatus::PENDING_CONFIRMATION, 'changed_by' => $request->user()->id]);
                if (in_array($deliveryMethod, ['SELF_PICKUP', 'SELLER_DELIVERY'], true)) {
                    OrderFulfillment::create([
                        'order_id' => $order->id,
                        'delivery_method' => $deliveryMethod,
                        'status' => 'PENDING',
                    ]);
                }
                if ($deliveryMethod === 'STANDARD_DELIVERY') {
                    Delivery::create([
                        'order_id' => $order->id,
                        'status' => DeliveryStatus::WAITING_FOR_RIDER,
                        'pickup_latitude' => $pickupCoordinates['latitude'],
                        'pickup_longitude' => $pickupCoordinates['longitude'],
                        'pickup_address' => $sellerProfile?->address ?: ($sellerLocationSnapshot['listing_pickup_locations'][0] ?? 'Seller pickup location'),
                    ]);
                }
                if ($paymentMethod === 'COD') {
                    DB::afterCommit(function () use ($order, $deliveryMethod): void {
                        if ($deliveryMethod === 'STANDARD_DELIVERY') {
                            app(RiderAssignmentService::class)->dispatchForOrder($order->id);
                        }
                        $seller = $order->seller;
                        if ($seller) {
                            $seller->notify(new OrderStatusChangedNotification($order->id, OrderStatus::PENDING_CONFIRMATION, $order->order_reference));
                        }
                    });
                }

                foreach ($sellerItems as $item) {
                    $listing = $item->listing;
                    $unitPrice = $item->getAttribute('checkout_unit_price');
                    $amountCents = PromotionPricingService::multiplyCents(PromotionPricingService::toCents($unitPrice), $item->quantity);
                    OrderItem::create(['order_id' => $order->id, 'listing_id' => $listing->id, 'quantity' => $item->quantity, 'unit_price' => $unitPrice, 'total_amount' => PromotionPricingService::fromCents($amountCents), 'pricing_type' => $listing->pricing_type]);
                }
            }

            if ($deliveryMethod !== 'SELF_PICKUP' && filled($data['delivery_quote_token'] ?? null)) {
                $currentQuoteToken = $this->deliveryQuoteToken($deliveryMethod, $shippingAddress ?? [], $deliveryQuoteSnapshots);
                abort_unless(
                    hash_equals($data['delivery_quote_token'], $currentQuoteToken),
                    409,
                    'The delivery location or fee changed while you were checking out. Review the refreshed delivery quote before placing your order.',
                );
            }

            $cart?->items()->delete();

            DB::table('checkout_idempotency_requests')
                ->where('id', $idempotencyRequestId)
                ->update([
                    'order_ids' => json_encode($orders->pluck('id')->map(fn (int $id): int => $id)->all(), JSON_THROW_ON_ERROR),
                    'status' => 'COMPLETED',
                    'updated_at' => now(),
                ]);

            return $orders;
        });

        if ($idempotencyReplay) {
            $order = $orders->firstOrFail();

            return response()->json([
                'message' => 'Checkout successful.',
                'order' => $order,
                'orders' => $orders->values(),
                'checkout_url' => null,
            ]);
        }

        $order = $orders->firstOrFail();

        return response()->json([
            'message' => 'Checkout successful.',
            'order' => $order->load('items'),
            'orders' => $orders->values()->map(fn (Order $currentOrder): Order => $currentOrder->load('items')),
            'checkout_url' => null,
        ]);
    }

    private function checkoutRequestFingerprint(array $data): string
    {
        unset($data['idempotency_key']);
        $canonicalize = function (array $values) use (&$canonicalize): array {
            if (! array_is_list($values)) {
                ksort($values);
            }
            foreach ($values as $key => $value) {
                if (is_array($value)) {
                    $values[$key] = $canonicalize($value);
                }
            }

            return $values;
        };

        return hash('sha256', json_encode($canonicalize($data), JSON_THROW_ON_ERROR));
    }

    private function completedCheckoutReplay(int $buyerId, string $idempotencyKey, string $requestHash): ?JsonResponse
    {
        $idempotencyRequest = DB::table('checkout_idempotency_requests')
            ->where('buyer_id', $buyerId)
            ->where('idempotency_key', $idempotencyKey)
            ->first();

        if (! $idempotencyRequest) {
            return null;
        }

        abort_unless(hash_equals($idempotencyRequest->request_hash, $requestHash), 409, 'This checkout key was already used with different order details.');
        abort_unless($idempotencyRequest->status === 'COMPLETED', 409, 'This checkout request is already being processed or has failed. Start a new checkout if needed.');

        $orderIds = json_decode($idempotencyRequest->order_ids ?? '[]', true, flags: JSON_THROW_ON_ERROR);
        $orders = Order::query()
            ->where('buyer_id', $buyerId)
            ->whereIn('id', $orderIds)
            ->with('items')
            ->get();
        abort_if(count($orderIds) === 0 || $orders->count() !== count($orderIds), 409, 'The previous checkout is no longer available.');
        $order = $orders->firstOrFail();

        return response()->json([
            'message' => 'Checkout successful.',
            'order' => $order,
            'orders' => $orders->values(),
            'checkout_url' => null,
        ]);
    }

    /**
     * @return array{id: int, discount_cents: int}
     */
    private function checkoutVoucher(int $sellerId, int $buyerId, string $code, int $subtotalCents, bool $lock): array
    {
        $query = DB::table('seller_vouchers')
            ->where('seller_id', $sellerId)
            ->where('code', Str::upper(trim($code)));
        if ($lock) {
            $query->lockForUpdate();
        }
        $voucher = $query->first();
        abort_unless($voucher && $voucher->status === 'ACTIVE', 422, 'The seller voucher is unavailable.');
        abort_if(now()->lt($voucher->starts_at) || now()->gt($voucher->expires_at), 422, 'The seller voucher is not currently valid.');
        abort_if(
            $subtotalCents < PromotionPricingService::toCents($voucher->minimum_order_amount),
            422,
            'The seller voucher minimum order amount has not been met.',
        );
        abort_if(
            DB::table('seller_voucher_redemptions')->where('voucher_id', $voucher->id)->where('buyer_id', $buyerId)->exists(),
            409,
            'This voucher has already been used by your account.',
        );
        if ($voucher->redemption_limit !== null) {
            abort_if(
                DB::table('seller_voucher_redemptions')->where('voucher_id', $voucher->id)->count() >= (int) $voucher->redemption_limit,
                409,
                'This seller voucher has reached its redemption limit.',
            );
        }

        $discountCents = $voucher->discount_type === 'PERCENT'
            ? PromotionPricingService::percentageOfCents($subtotalCents, $voucher->discount_value)
            : PromotionPricingService::toCents($voucher->discount_value);
        if ($voucher->maximum_discount !== null) {
            $discountCents = min($discountCents, PromotionPricingService::toCents($voucher->maximum_discount));
        }
        $discountCents = min($discountCents, $subtotalCents);
        abort_if($discountCents < 1, 422, 'The seller voucher does not apply a discount to this order.');

        return ['id' => (int) $voucher->id, 'discount_cents' => $discountCents];
    }

    private function cartItemsWithSelectedQuantities(Cart $cart, ?array $selections): Collection
    {
        $items = $cart->items()->with('listing.seller.sellerProfile')->get();
        if ($selections === null) {
            return $items;
        }

        $selectedQuantities = collect($selections)->keyBy('cart_item_id');
        abort_unless(
            $selectedQuantities->count() === $items->count()
                && $items->every(fn (CartItem $item): bool => $selectedQuantities->has($item->id)),
            422,
            'Checkout quantities must match the livestock listings in your cart.',
        );

        return $items->map(function (CartItem $item) use ($selectedQuantities): CartItem {
            $item->quantity = (int) $selectedQuantities->get($item->id)['quantity'];

            return $item;
        });
    }

    /**
     * @param  Collection<int, CartItem>|Collection<int, object>  $items
     * @return array<string, mixed>
     */
    private function sellerLocationSnapshot(?SellerProfile $profile, Collection $items): array
    {
        return [
            'business_name' => $profile?->business_name,
            'address' => $profile?->address,
            'pickup_barangay' => $profile?->pickup_barangay,
            'pickup_city_municipality' => $profile?->pickup_city_municipality,
            'pickup_province' => $profile?->pickup_province,
            'latitude' => $profile?->pickup_location_confirmed ? $profile->latitude : null,
            'longitude' => $profile?->pickup_location_confirmed ? $profile->longitude : null,
            'pickup_location_confirmed' => (bool) $profile?->pickup_location_confirmed,
            'pickup_instructions' => $profile?->pickup_instructions,
            'listing_pickup_locations' => $items
                ->map(fn ($item): ?string => $item->listing?->pickup_location)
                ->filter(fn (?string $location): bool => is_string($location) && trim($location) !== '')
                ->map(fn (string $location): string => trim($location))
                ->unique()
                ->values()
                ->all(),
        ];
    }

    /**
     * @param  array<string, mixed>  $buyerLocation
     * @param  array<string, array<string, mixed>>  $sellerQuotes
     */
    private function deliveryQuoteToken(string $deliveryMethod, array $buyerLocation, array $sellerQuotes): string
    {
        ksort($sellerQuotes);
        $locationFields = [
            'street_address',
            'address_line2',
            'barangay',
            'city_municipality',
            'province',
            'postal_code',
            'latitude',
            'longitude',
        ];
        $normalizedBuyerLocation = [];
        foreach ($locationFields as $field) {
            $value = $buyerLocation[$field] ?? null;
            $normalizedBuyerLocation[$field] = in_array($field, ['latitude', 'longitude'], true)
                ? ($value === null ? null : round((float) $value, 7))
                : (is_string($value) ? trim($value) : null);
        }

        return hash('sha256', json_encode([
            'delivery_method' => $deliveryMethod,
            'buyer_location' => $normalizedBuyerLocation,
            'seller_quotes' => $sellerQuotes,
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    }

    private function supportedPaymentMethods(): array
    {
        return ['COD', 'GCASH', 'QRPH'];
    }
}
