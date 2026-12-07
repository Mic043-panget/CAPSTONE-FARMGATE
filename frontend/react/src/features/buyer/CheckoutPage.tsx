import React from 'react';
import api from '../../lib/api';
import type { User } from '../../shared/types';
import { confirmAction, showError, showSuccess } from '../../lib/alerts';
import { LoadingSkeleton } from '../../shared/components/LoadingSkeleton';

const LocationMap = React.lazy(() => import('../../shared/components/LocationMap').then((module) => ({ default: module.LocationMap })));

import { useFormValidation } from '../../shared/hooks/useFormValidation';
import { philippineMobileNumber, required } from '../../shared/validation';

function quantityDraftError(value: string | undefined, maximum: number): string | null {
    if (value === undefined) return null;
    const quantity = Number(value);
    return Number.isInteger(quantity) && quantity >= 1 && quantity <= maximum
        ? null
        : `Enter a whole number from 1 to ${maximum}.`;
}

type CheckoutAddress = {
    id: number;
    label: string;
    recipient_name: string;
    phone_number: string;
    province: string;
    city_municipality: string;
    barangay: string;
    postal_code: string;
    street_address: string;
    address_line2: string | null;
    delivery_notes: string | null;
    latitude: number;
    longitude: number;
    is_default: boolean;
};

type ShippingAddress = Omit<CheckoutAddress, 'id' | 'is_default'> & { label: string };

type CheckoutLine = {
    listing_id: number;
    seller_id: number;
    cart_item_id: number | null;
    name: string;
    quantity: number;
    available_quantity: number;
    unit_price: number;
    original_unit_price?: number;
    promotion_name?: string | null;
    pricing_type: 'PER_KILO' | 'PER_HEAD';
    image_url: string | null;
};

type CheckoutQuote = {
    subtotal: string;
    discount: string;
    shipping: string;
    fees: string;
    total: string;
    delivery_distances_km: Record<string, number>;
    delivery_distance_methods: Record<string, 'OSRM_ROAD_ROUTE' | 'OSRM_BARANGAY_ESTIMATE'>;
    delivery_quote_token: string | null;
    seller_delivery_available: boolean;
    available_delivery_methods: DeliveryMethod[];
    delivery_method_available: boolean;
    available_payment_methods: PaymentMethod[];
};
type BuyNowSelection = { listingId: number; quantity: number } | null;
type DeliveryMethod = 'SELF_PICKUP' | 'SELLER_DELIVERY' | 'STANDARD_DELIVERY';
type PaymentMethod = 'COD' | 'GCASH' | 'QRPH';

type CheckoutPageProps = {
    user: User;
    buyNow: BuyNowSelection;
    onCancel: () => void;
    onManageAddresses: () => void;
    onComplete: (orderId: number, fromCart: boolean) => void;
    onError: (message: string) => void;
};

const steps = ['Shipping', 'Payment', 'Review'];
const cities = ['Calapan City', 'Bongabong', 'Pinamalayan', 'Roxas', 'Mansalay'];
const postalCodes: Record<string, string> = {
    'Calapan City': '5200',
    Bongabong: '5211',
    Pinamalayan: '5208',
    Roxas: '5212',
    Mansalay: '5213',
};
const bongabongBarangays = [
    'Anilao', 'Aplaya', 'Bagong Bayan I', 'Bagong Bayan II', 'Batangan', 'Bukal', 'Camantigue', 'Carmundo',
    'Cawayan', 'Dayhagan', 'Formon', 'Hagan', 'Hagupit', 'Ipil', 'Kaligtasan', 'Labasan', 'Labonan',
    'Libertad', 'Lisap', 'Luna', 'Malitbog', 'Mapang', 'Masaguisi', 'Mina de Oro', 'Morente', 'Ogbot',
    'Orconuma', 'Poblacion', 'Pulosahi', 'Sagana', 'San Isidro', 'San Jose', 'San Juan', 'Sta. Cruz',
    'Sigange', 'Tawas',
];
const defaultCoordinates = { latitude: 12.7321, longitude: 121.3654 };
const paymentOptions: { value: PaymentMethod; title: string; detail: string; mark: string }[] = [
    { value: 'COD', title: 'Cash on Delivery (COD)', detail: 'Pay the seller or rider at handover', mark: '₱' },
    { value: 'GCASH', title: 'GCash', detail: 'Pay using the seller’s uploaded GCash QR', mark: 'G' },
    { value: 'QRPH', title: 'QR Ph', detail: 'Pay using the seller’s uploaded wallet QR Ph', mark: 'Q' },
];

function emptyShippingAddress(user: User): ShippingAddress {
    return {
        label: 'Checkout',
        recipient_name: user.name,
        phone_number: user.phone_number ?? '',
        province: 'Oriental Mindoro',
        city_municipality: 'Bongabong',
        barangay: '',
        postal_code: '5211',
        street_address: '',
        address_line2: '',
        delivery_notes: '',
        latitude: defaultCoordinates.latitude,
        longitude: defaultCoordinates.longitude,
    };
}

function addressText(address: Pick<ShippingAddress, 'street_address' | 'address_line2' | 'barangay' | 'city_municipality' | 'province' | 'postal_code'>): string {
    return [address.street_address, address.address_line2, address.barangay, address.city_municipality, address.province, address.postal_code].filter(Boolean).join(', ');
}

function peso(amount: number | string): string {
    return `₱${Number(amount).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function CheckoutPage({ user, buyNow, onCancel, onManageAddresses, onComplete, onError }: CheckoutPageProps) {
    const [deliveryMethod, setDeliveryMethod] = React.useState<DeliveryMethod>('SELF_PICKUP');
    const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>('COD');
    const [addresses, setAddresses] = React.useState<CheckoutAddress[]>([]);
    const [shippingAddress, setShippingAddress] = React.useState<ShippingAddress>(() => emptyShippingAddress(user));
    const [locationConfirmed, setLocationConfirmed] = React.useState(false);
    const [showSavedAddresses, setShowSavedAddresses] = React.useState(true);
    const [showMap, setShowMap] = React.useState(false);
    const [items, setItems] = React.useState<CheckoutLine[]>([]);
    const [quantityDrafts, setQuantityDrafts] = React.useState<Record<number, string>>({});
    const [quote, setQuote] = React.useState<CheckoutQuote | null>(null);
    const [sellerDeliveryAvailable, setSellerDeliveryAvailable] = React.useState<boolean | null>(null);
    const [availableDeliveryMethods, setAvailableDeliveryMethods] = React.useState<DeliveryMethod[]>(['SELF_PICKUP', 'STANDARD_DELIVERY']);
    const [availablePaymentMethods, setAvailablePaymentMethods] = React.useState<PaymentMethod[]>(['COD']);
    const [loading, setLoading] = React.useState(true);
    const [quoteLoading, setQuoteLoading] = React.useState(false);
    const [submitting, setSubmitting] = React.useState(false);
    const [error, setError] = React.useState('');
    const [quoteRevision, setQuoteRevision] = React.useState(0);
    const [quoteUpdateNotice, setQuoteUpdateNotice] = React.useState('');
    const [voucherCodes, setVoucherCodes] = React.useState<Record<number, string>>({});
    const checkoutRequestRef = React.useRef<{ fingerprint: string; key: string } | null>(null);

    React.useEffect(() => {
        let active = true;
        setLoading(true);
        const itemsRequest = buyNow
            ? api.get<{ listing: { id: number; seller_id: number; name: string; quantity: number; pricing_type: 'PER_KILO' | 'PER_HEAD'; price_per_kilo?: string; price_per_head?: string; original_price?: string; current_price?: string; promotion?: { name: string } | null; images: { url: string }[] } }>(`/api/listings/${buyNow.listingId}`).then((response) => {
                const listing = response.data.listing;
                return [{
                    listing_id: listing.id,
                    seller_id: listing.seller_id,
                    cart_item_id: null,
                    name: listing.name,
                    quantity: buyNow.quantity,
                    available_quantity: listing.quantity,
                    unit_price: Number(listing.current_price ?? (listing.pricing_type === 'PER_KILO' ? listing.price_per_kilo : listing.price_per_head)),
                    original_unit_price: listing.promotion ? Number(listing.original_price) : undefined,
                    promotion_name: listing.promotion?.name,
                    pricing_type: listing.pricing_type,
                    image_url: listing.images[0]?.url ?? null,
                } satisfies CheckoutLine];
            })
            : api.get<{ items: { id: number; listing_id: number; quantity: number; unit_price: number; listing: { seller_id: number; name: string; quantity: number; pricing_type: 'PER_KILO' | 'PER_HEAD'; original_price?: string; promotion?: { name: string } | null; images: { url: string; alt_text?: string | null }[] } | null }[] }>('/api/cart').then((response) => response.data.items.map((item): CheckoutLine => ({
                listing_id: item.listing_id,
                seller_id: item.listing?.seller_id ?? 0,
                cart_item_id: item.id,
                name: item.listing?.name ?? 'Listing unavailable',
                quantity: item.quantity,
                available_quantity: item.listing?.quantity ?? item.quantity,
                unit_price: item.unit_price,
                original_unit_price: item.listing?.promotion && item.listing.original_price ? Number(item.listing.original_price) : undefined,
                promotion_name: item.listing?.promotion?.name,
                pricing_type: item.listing?.pricing_type ?? 'PER_HEAD',
                image_url: item.listing?.images[0]?.url ?? null,
            })));

        Promise.all([itemsRequest, api.get<{ addresses: CheckoutAddress[] }>('/api/buyer/addresses')])
            .then(([checkoutItems, addressResponse]) => {
                if (!active) return;
                setItems(checkoutItems);
                setAddresses(addressResponse.data.addresses);
                const address = addressResponse.data.addresses.find((saved) => saved.is_default) ?? addressResponse.data.addresses[0];
                if (address) {
                    setShippingAddress({ ...address, address_line2: address.address_line2 ?? '', delivery_notes: address.delivery_notes ?? '' });
                    setLocationConfirmed(true);
                }
            })
            .catch((requestError: any) => {
                if (!active) return;
                const message = requestError.userMessage ?? 'Checkout details could not be loaded.';
                setError(message);
                onError(message);
            })
            .finally(() => { if (active) setLoading(false); });

        return () => { active = false; };
    }, [buyNow, onError]);

    React.useEffect(() => {
        if (!items.length) return;
        if (!items.every((item) => Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= item.available_quantity)) {
            setQuote(null);
            setQuoteLoading(false);
            return;
        }
        if (deliveryMethod !== 'SELF_PICKUP' && !locationConfirmed) {
            setQuote(null);
            return;
        }
        let active = true;
        setQuoteLoading(true);
        api.post<CheckoutQuote>('/api/checkout/quote', {
            ...(buyNow
                ? { listing_id: buyNow.listingId, quantity: items[0].quantity }
                : { items: items.map((item) => ({ cart_item_id: item.cart_item_id, quantity: item.quantity })) }),
            seller_vouchers: Object.entries(voucherCodes)
                .filter(([, code]) => code.trim())
                .map(([sellerId, code]) => ({ seller_id: Number(sellerId), code })),
            delivery_method: deliveryMethod,
            payment_method: paymentMethod,
            ...(deliveryMethod !== 'SELF_PICKUP' ? {
                latitude: shippingAddress.latitude,
                longitude: shippingAddress.longitude,
                shipping_address: {
                    street_address: shippingAddress.street_address,
                    address_line2: shippingAddress.address_line2,
                    barangay: shippingAddress.barangay,
                    city_municipality: shippingAddress.city_municipality,
                    province: shippingAddress.province,
                    postal_code: shippingAddress.postal_code,
                },
            } : {}),
        }).then((response) => {
            if (active) {
                const nextDeliveryMethods = response.data.available_delivery_methods ?? [];
                const nextPaymentMethods = response.data.available_payment_methods ?? [];
                setAvailableDeliveryMethods(nextDeliveryMethods);
                setAvailablePaymentMethods(nextPaymentMethods);
                if (nextDeliveryMethods.length === 0) {
                    setQuote(null);
                    setError('No delivery method is available for every seller in your order.');
                    return;
                }
                if (nextPaymentMethods.length === 0) {
                    setQuote(null);
                    setError('No payment method is available for every seller in your order.');
                    return;
                }
                if (!nextDeliveryMethods.includes(deliveryMethod)) {
                    setQuote(null);
                    setDeliveryMethod(nextDeliveryMethods[0] ?? 'SELF_PICKUP');
                    setQuoteUpdateNotice('Seller fulfillment options changed. Choose an available delivery method.');
                    return;
                }
                if (!nextPaymentMethods.includes(paymentMethod)) {
                    setQuote(null);
                    setPaymentMethod(nextPaymentMethods[0] ?? 'COD');
                    setQuoteUpdateNotice('The selected payment method is no longer available. Choose an available option.');
                    return;
                }
                setQuote(response.data);
                setSellerDeliveryAvailable(response.data.seller_delivery_available);
                setQuoteUpdateNotice('');
                setError('');
            }
        }).catch((requestError: any) => {
            if (active) {
                setQuote(null);
                setError(requestError.userMessage
                    ?? requestError.response?.data?.errors?.delivery_location?.[0]
                    ?? requestError.response?.data?.message
                    ?? 'Delivery and order fees could not be calculated.');
            }
        }).finally(() => { if (active) setQuoteLoading(false); });
        return () => { active = false; };
    }, [buyNow, deliveryMethod, paymentMethod, items.map((item) => `${item.listing_id}:${item.quantity}`).join(','), locationConfirmed, shippingAddress.latitude, shippingAddress.longitude, shippingAddress.street_address, shippingAddress.address_line2, shippingAddress.barangay, shippingAddress.city_municipality, shippingAddress.province, shippingAddress.postal_code, quoteRevision, voucherCodes]);

    const subtotal = items.reduce((total, item) => total + item.quantity * item.unit_price, 0);
    const requiredAddress = deliveryMethod !== 'SELF_PICKUP';
    const checkoutValidationRef = React.useRef<HTMLDivElement>(null);
    const checkoutValues = {
        phone_number: shippingAddress.phone_number,
        city_municipality: shippingAddress.city_municipality,
        barangay: shippingAddress.barangay,
        postal_code: shippingAddress.postal_code,
        street_address: shippingAddress.street_address,
        locationConfirmed,
    };
    const checkoutValidation = useFormValidation(checkoutValues, {
        rules: {
            phone_number: (value) => philippineMobileNumber(value),
            city_municipality: (value) => requiredAddress ? required(value, 'City/Municipality') : null,
            barangay: (value) => requiredAddress ? required(value, 'Barangay') : null,
            postal_code: (value) => requiredAddress ? required(value, 'Postal code') : null,
            street_address: (value) => requiredAddress ? required(value, 'Street address') : null,
            locationConfirmed: () => locationConfirmed
                && Number.isFinite(shippingAddress.latitude)
                && Number.isFinite(shippingAddress.longitude)
                ? null
                : requiredAddress
                    ? 'Pin your exact delivery location on the map so the delivery fee can be calculated.'
                    : null,
        },
        fieldNameMap: {
            'shipping_address.phone_number': 'phone_number',
            'shipping_address.city_municipality': 'city_municipality',
            'shipping_address.barangay': 'barangay',
            'shipping_address.postal_code': 'postal_code',
            'shipping_address.street_address': 'street_address',
            'shipping_address.latitude': 'locationConfirmed',
            'shipping_address.longitude': 'locationConfirmed',
            'buyer_location.phone_number': 'phone_number',
            'buyer_location.city_municipality': 'city_municipality',
            'buyer_location.barangay': 'barangay',
            'buyer_location.postal_code': 'postal_code',
            'buyer_location.street_address': 'street_address',
            'buyer_location.latitude': 'locationConfirmed',
            'buyer_location.longitude': 'locationConfirmed',
            latitude: 'locationConfirmed',
            longitude: 'locationConfirmed',
        },
        formRef: checkoutValidationRef,
    });
    let checkoutHasFieldErrors = false;

    function updateAddress<K extends keyof ShippingAddress>(key: K, value: ShippingAddress[K]) {
        if (key === 'phone_number') checkoutValidation.markFieldChanged('phone_number');
        if (key === 'city_municipality') checkoutValidation.markFieldChanged('city_municipality');
        if (key === 'barangay') checkoutValidation.markFieldChanged('barangay');
        if (key === 'postal_code') checkoutValidation.markFieldChanged('postal_code');
        if (key === 'street_address') checkoutValidation.markFieldChanged('street_address');
        setShippingAddress((current) => ({ ...current, [key]: value }));
        setError('');
    }

    function updateQuantity(item: CheckoutLine, value: string) {
        setError('');
        setQuantityDrafts((current) => ({ ...current, [item.listing_id]: value }));
        const quantity = Number(value);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > item.available_quantity) return;
        setItems((current) => current.map((line) => line.listing_id === item.listing_id ? { ...line, quantity } : line));
    }

    function finishQuantityEdit(item: CheckoutLine) {
        setQuantityDrafts((current) => {
            const next = { ...current };
            delete next[item.listing_id];
            return next;
        });
    }

    function selectSavedAddress(address: CheckoutAddress) {
        setShippingAddress({ ...address, address_line2: address.address_line2 ?? '', delivery_notes: address.delivery_notes ?? '' });
        setLocationConfirmed(true);
        checkoutValidation.markFieldChanged('phone_number');
        checkoutValidation.markFieldChanged('city_municipality');
        checkoutValidation.markFieldChanged('barangay');
        checkoutValidation.markFieldChanged('postal_code');
        checkoutValidation.markFieldChanged('street_address');
        checkoutValidation.markFieldChanged('locationConfirmed');
        setError('');
    }

    function updateCity(city: string) {
        checkoutValidation.markFieldChanged('city_municipality');
        checkoutValidation.markFieldChanged('barangay');
        checkoutValidation.markFieldChanged('postal_code');
        setShippingAddress((current) => ({ ...current, city_municipality: city, barangay: '', postal_code: postalCodes[city] ?? current.postal_code }));
        setError('');
    }

    function validateCheckout(): string | null {
        checkoutHasFieldErrors = false;
        if (!items.length) return 'There is no livestock in your order.';
        if (items.some((item) => !Number.isInteger(item.quantity)
            || item.quantity < 1
            || item.quantity > item.available_quantity
            || quantityDraftError(quantityDrafts[item.listing_id], item.available_quantity) !== null)) {
            return 'Choose a valid quantity for every livestock listing before continuing.';
        }
        const formValidation = checkoutValidation.validateForm();
        if (!formValidation.isValid) {
            checkoutHasFieldErrors = true;
            return Object.values(formValidation.errors)[0] ?? 'Review the highlighted checkout information.';
        }
        if (requiredAddress && !quote) return error || 'Delivery fees are not available yet. Check that the seller has saved a pickup location.';
        if (!availableDeliveryMethods.includes(deliveryMethod)) return 'The selected delivery method is no longer available.';
        if (!availablePaymentMethods.includes(paymentMethod)) return 'The selected payment method is no longer available.';
        return null;
    }

    async function placeOrder() {
        const validationMessage = validateCheckout();
        if (validationMessage) {
            setError(checkoutHasFieldErrors ? '' : validationMessage);
            return;
        }
        const submittedValues = { ...checkoutValues };

        if (paymentMethod === 'COD') {
            const cashInstructions = deliveryMethod === 'SELF_PICKUP'
                ? 'Pay cash directly to the seller when you pick up the livestock.'
                : deliveryMethod === 'SELLER_DELIVERY'
                    ? 'Pay cash directly to the seller when they deliver the livestock.'
                    : 'Pay cash to the rider when your livestock arrives.';
            const confirmed = await confirmAction({ title: 'Place your order?', text: `The order will be sent to the seller for confirmation. ${cashInstructions}`, confirmText: 'Place order' });
            if (!confirmed) return;
        } else {
            const confirmed = await confirmAction({
                title: 'Place your order?',
                text: `After the order is placed, use the seller’s ${paymentOptions.find((option) => option.value === paymentMethod)?.title} QR and upload your transfer proof. The seller must verify receipt before the order can proceed.`,
                confirmText: 'Place order',
            });
            if (!confirmed) return;
        }

        setSubmitting(true);
        setError('');
        try {
            const requestBody = {
                ...(buyNow
                    ? { listing_id: buyNow.listingId, quantity: items[0].quantity }
                    : { items: items.map((item) => ({ cart_item_id: item.cart_item_id, quantity: item.quantity })) }),
                delivery_method: deliveryMethod,
                payment_method: paymentMethod,
                ...(requiredAddress ? {
                    shipping_address: shippingAddress,
                    delivery_quote_token: quote?.delivery_quote_token,
                } : {}),
                ...(!requiredAddress ? {
                    buyer_contact: {
                        recipient_name: user.name,
                        phone_number: shippingAddress.phone_number,
                    },
                } : {}),
                seller_vouchers: Object.entries(voucherCodes)
                    .filter(([, code]) => code.trim())
                    .map(([sellerId, code]) => ({ seller_id: Number(sellerId), code })),
            };
            const fingerprint = JSON.stringify(requestBody);
            if (!checkoutRequestRef.current || checkoutRequestRef.current.fingerprint !== fingerprint) {
                checkoutRequestRef.current = { fingerprint, key: crypto.randomUUID() };
            }
            const response = await api.post<{ order: { id: number; order_reference: string } }>('/api/checkout', {
                ...requestBody,
                idempotency_key: checkoutRequestRef.current.key,
            });
            showSuccess(paymentMethod === 'COD'
                ? `Order ${response.data.order.order_reference} placed for seller confirmation.`
                : `Order ${response.data.order.order_reference} placed. Open the order to pay using the seller QR and submit proof.`);
            onComplete(response.data.order.id, !buyNow);
        } catch (requestError: any) {
            if (requestError.response?.status === 502) {
                checkoutRequestRef.current = null;
            }
            const fallbackMessage = requestError.userMessage
                ?? requestError.response?.data?.errors?.delivery_location?.[0]
                ?? requestError.response?.data?.message
                ?? 'Checkout could not be completed.';
            const appliedErrors = checkoutValidation.applyBackendErrors(
                requestError.response?.data?.errors,
                submittedValues,
                fallbackMessage,
            );
            setError(appliedErrors.formMessage ?? '');
            if (appliedErrors.formMessage) onError(appliedErrors.formMessage);
            if (requiredAddress && requestError.response?.status === 409) {
                setQuote(null);
                setQuoteUpdateNotice('The delivery location or fee changed. Review the refreshed distance and total, then place the order again.');
                setQuoteRevision((revision) => revision + 1);
            }
        } finally {
            setSubmitting(false);
        }
    }

    return <main className="buyer-checkout-screen" aria-labelledby="checkout-title">
        <header className="buyer-checkout-header">
            <button className="buyer-checkout-back" type="button" onClick={onCancel}>← Back</button>
            <div><p className="eyebrow">FARMGATE purchase</p><h1 id="checkout-title">Checkout</h1><p>Complete your purchase in a few simple steps</p></div>
        </header>
        <nav className="buyer-checkout-progress" aria-label="Checkout progress">
            {steps.map((label, index) => <React.Fragment key={label}>
                <div className={`buyer-checkout-step${index === 0 ? ' active' : ''}`} aria-current={index === 0 ? 'step' : undefined}><span>{index + 1}</span><strong>{label}</strong></div>
                {index < steps.length - 1 && <span className="buyer-checkout-progress-line" />}
            </React.Fragment>)}
        </nav>
        {loading ? <LoadingSkeleton variant="detail" count={2} label="Loading checkout details" /> :         <div ref={checkoutValidationRef} className="buyer-checkout-layout">
            <section className="buyer-checkout-main">
                <div className="buyer-checkout-section">
                    <header><h2>Personal &amp; {requiredAddress ? 'Shipping' : 'Pickup'} Information</h2><p>{requiredAddress ? 'Enter your contact details and delivery address' : 'Provide a contact number; no buyer delivery address is needed for seller pickup'}</p></header>
                    <div className="buyer-checkout-form-card">
                        <h3>Personal Details</h3>
                        <div className="buyer-checkout-form-grid">
                            <label className="buyer-checkout-form-field">Full Name<input id="input-name" value={user.name} readOnly /></label>
                            <label className="buyer-checkout-form-field">Email Address<input id="input-email" type="email" value={user.email} readOnly /></label>
                            <label className="buyer-checkout-form-field buyer-checkout-form-field-full">Contact Phone Number<input id="input-phone" name="phone_number" type="tel" inputMode="tel" autoComplete="tel" required value={shippingAddress.phone_number} onChange={(event) => updateAddress('phone_number', event.target.value)} placeholder="09XXXXXXXXX or +639XXXXXXXXX" aria-invalid={Boolean(checkoutValidation.errors.phone_number)} aria-describedby={checkoutValidation.errors.phone_number ? 'buyer-checkout-phone-error' : undefined} />{checkoutValidation.errors.phone_number && <span id="buyer-checkout-phone-error" className="field-error" role="status">{checkoutValidation.errors.phone_number}</span>}<small>The seller needs this number to coordinate pickup or delivery. Format: 09XXXXXXXXX or +639XXXXXXXXX</small></label>
                        </div>
                    </div>
                    {!requiredAddress && <aside className="buyer-checkout-instructions"><strong>Self Pick-up</strong><p>You will collect the livestock at the seller's saved location. Your home address and map pin are not shared or required.</p></aside>}
                    <section className="buyer-checkout-addresses" hidden={!requiredAddress}>
                        <div className="buyer-checkout-subheading"><h3>Shipping Address</h3><div className="buyer-checkout-address-actions">
                            {addresses.length > 0 && <button type="button" className="buyer-checkout-muted-button" onClick={() => setShowSavedAddresses((visible) => !visible)}>{showSavedAddresses ? 'Hide' : 'Show'} Saved ({addresses.length})</button>}
                            <button type="button" className="buyer-checkout-muted-button" onClick={onManageAddresses}>Manage</button>
                        </div></div>
                        {showSavedAddresses && addresses.length > 0 && <div className="buyer-checkout-address-list">{addresses.map((address) => {
                            const selected = address.latitude === shippingAddress.latitude && address.longitude === shippingAddress.longitude && address.street_address === shippingAddress.street_address;
                            return <button type="button" className={`buyer-checkout-saved-address${selected ? ' selected' : ''}`} key={address.id} onClick={() => selectSavedAddress(address)}>
                                <span><strong>{address.label}{address.is_default && <em>Default</em>}</strong><small>{address.recipient_name} · {address.phone_number}</small><small>{addressText(address)}</small></span>
                            </button>;
                        })}</div>}
                        <div className="buyer-checkout-form-grid buyer-checkout-address-form">
                            <label className="buyer-checkout-form-field">Province<select value={shippingAddress.province} onChange={(event) => updateAddress('province', event.target.value)}><option value="Oriental Mindoro">Oriental Mindoro</option></select></label>
                            <label className="buyer-checkout-form-field">City/Municipality<select name="city_municipality" value={shippingAddress.city_municipality} onChange={(event) => updateCity(event.target.value)} aria-invalid={Boolean(checkoutValidation.errors.city_municipality)} aria-describedby={checkoutValidation.errors.city_municipality ? 'buyer-checkout-city-error' : undefined}>{cities.map((city) => <option key={city} value={city}>{city}</option>)}</select>{checkoutValidation.errors.city_municipality && <span id="buyer-checkout-city-error" className="field-error" role="status">{checkoutValidation.errors.city_municipality}</span>}</label>
                            <label className="buyer-checkout-form-field">Barangay{shippingAddress.city_municipality === 'Bongabong' ? <select name="barangay" value={shippingAddress.barangay} onChange={(event) => updateAddress('barangay', event.target.value)} required={requiredAddress} aria-invalid={Boolean(checkoutValidation.errors.barangay)} aria-describedby={checkoutValidation.errors.barangay ? 'buyer-checkout-barangay-error' : undefined}><option value="">-- Select Barangay --</option>{bongabongBarangays.map((barangay) => <option key={barangay} value={barangay}>{barangay}</option>)}</select> : <input name="barangay" value={shippingAddress.barangay} onChange={(event) => updateAddress('barangay', event.target.value)} placeholder="Barangay" required={requiredAddress} aria-invalid={Boolean(checkoutValidation.errors.barangay)} aria-describedby={checkoutValidation.errors.barangay ? 'buyer-checkout-barangay-error' : undefined} />}{checkoutValidation.errors.barangay && <span id="buyer-checkout-barangay-error" className="field-error" role="status">{checkoutValidation.errors.barangay}</span>}</label>
                            <label className="buyer-checkout-form-field">Zip Code<input name="postal_code" value={shippingAddress.postal_code} onChange={(event) => updateAddress('postal_code', event.target.value)} placeholder="Postal code" aria-invalid={Boolean(checkoutValidation.errors.postal_code)} aria-describedby={checkoutValidation.errors.postal_code ? 'buyer-checkout-postal-error' : undefined} />{checkoutValidation.errors.postal_code && <span id="buyer-checkout-postal-error" className="field-error" role="status">{checkoutValidation.errors.postal_code}</span>}<small>Automatically filled based on city (you can edit if needed)</small></label>
                            <label className="buyer-checkout-form-field buyer-checkout-form-field-full">Street Address / House No.<input name="street_address" value={shippingAddress.street_address} onChange={(event) => updateAddress('street_address', event.target.value)} placeholder="House No., Street Name, Subdivision" required={requiredAddress} aria-invalid={Boolean(checkoutValidation.errors.street_address)} aria-describedby={checkoutValidation.errors.street_address ? 'buyer-checkout-street-error' : undefined} />{checkoutValidation.errors.street_address && <span id="buyer-checkout-street-error" className="field-error" role="status">{checkoutValidation.errors.street_address}</span>}</label>
                            <label className="buyer-checkout-form-field buyer-checkout-form-field-full">Additional Info (Optional)<input value={shippingAddress.address_line2 ?? ''} onChange={(event) => updateAddress('address_line2', event.target.value)} placeholder="Landmark, building name, floor, etc." /></label>
                        </div>
                        <button className="buyer-checkout-map-toggle" type="button" data-validation-name="locationConfirmed" aria-invalid={Boolean(checkoutValidation.errors.locationConfirmed)} aria-expanded={showMap} onClick={() => setShowMap((visible) => !visible)}>⌖ &nbsp; Pin Your Exact Location{requiredAddress ? ' (Required for delivery)' : ' (Required for your order)'}</button>
                        <p className="buyer-checkout-map-help">Your saved or pinned location is included in order details so the seller can see the route, including for self-pickup.</p>
                        {showMap && <React.Suspense fallback={<p className="buyer-checkout-hint">Loading location map...</p>}><LocationMap latitude={shippingAddress.latitude} longitude={shippingAddress.longitude} showAutoPin onChange={(latitude, longitude) => {
                            checkoutValidation.markFieldChanged('locationConfirmed');
                            setShippingAddress((address) => ({ ...address, latitude, longitude }));
                            setLocationConfirmed(true);
                            setError('');
                        }} tooltip="Drag to your exact delivery location" /></React.Suspense>}
                        {checkoutValidation.errors.locationConfirmed
                            ? <p className="field-error" role="status">{checkoutValidation.errors.locationConfirmed}</p>
                            : !locationConfirmed && <p className="buyer-checkout-location-required">{requiredAddress ? 'Pin your location before delivery fees can be calculated.' : 'Select a saved address or pin your location to place this order.'}</p>}
                    </section>
                    <section className="buyer-checkout-choice-section">
                        <header><h2>Payment Method</h2><p>Choose how you want to pay</p></header>
                        <fieldset className="buyer-checkout-payment"><legend>Select Payment Method</legend>{paymentOptions.filter((option) => availablePaymentMethods.includes(option.value)).map((option) => <label className={`buyer-checkout-choice${paymentMethod === option.value ? ' selected' : ''}`} key={option.value}>
                            <input type="radio" name="payment-method" checked={paymentMethod === option.value} onChange={() => setPaymentMethod(option.value)} />
                            <span className="buyer-checkout-choice-mark" aria-hidden="true">{option.mark}</span><span><strong>{option.title}</strong><small>{option.detail}</small></span>
                        </label>)}</fieldset>
                        <aside className="buyer-checkout-instructions">
                            <strong>Payment method availability for this order:</strong>
                            <ul className="buyer-checkout-payment-method-summary" aria-label="Payment method availability">
                                {paymentOptions.map((option) => {
                                    const available = availablePaymentMethods.includes(option.value);
                                    const status = available
                                        ? 'Available'
                                        : quoteLoading
                                            ? 'Checking seller settings...'
                                            : quote
                                                ? 'Unavailable — at least one seller must enable it and add its QR'
                                                : 'Seller availability not verified';
                                    return <li className={available ? '' : 'unavailable'} key={option.value}>
                                        <span>{option.title}</span><small>{status}</small>
                                    </li>;
                                })}
                            </ul>
                            {paymentMethod === 'COD'
                                ? <><strong>Cash payment instructions:</strong><ul><li>{deliveryMethod === 'SELF_PICKUP' ? 'Pay the seller directly at pickup' : deliveryMethod === 'SELLER_DELIVERY' ? 'Pay the seller directly at delivery' : 'Pay the rider at delivery'}</li><li>Inspect the livestock before confirming receipt</li><li>Payment is accepted in cash only</li></ul></>
                                : <><strong>QR payment instructions:</strong><ul><li>Place your order, then open its details to view the seller’s saved QR</li><li>Verify the recipient and exact amount in your wallet before confirming</li><li>Upload the transfer receipt; the seller must verify the funds before fulfillment</li></ul></>}
                        </aside>
                    </section>
                    <section className="buyer-checkout-choice-section">
                        <header><h2>Delivery Method</h2><p>Select how you want to receive your livestock</p></header>
                        <fieldset className="buyer-checkout-delivery"><legend>Delivery Method</legend>
                            <label className={`buyer-checkout-choice${deliveryMethod === 'SELF_PICKUP' ? ' selected' : ''}`}>
                                <input type="radio" name="delivery-method" checked={deliveryMethod === 'SELF_PICKUP'} disabled={!availableDeliveryMethods.includes('SELF_PICKUP')} onChange={() => setDeliveryMethod('SELF_PICKUP')} />
                                <span className="buyer-checkout-choice-mark" aria-hidden="true">⌖</span><span><strong>Self Pick-up</strong><small>Pick up your order from the seller's location</small></span><b>FREE</b>
                            </label>
                            <label className={`buyer-checkout-choice${deliveryMethod === 'SELLER_DELIVERY' ? ' selected' : ''}`}>
                                <input type="radio" name="delivery-method" checked={deliveryMethod === 'SELLER_DELIVERY'} disabled={sellerDeliveryAvailable !== true || !availableDeliveryMethods.includes('SELLER_DELIVERY')} onChange={() => setDeliveryMethod('SELLER_DELIVERY')} />
                                <span className="buyer-checkout-choice-mark" aria-hidden="true">▣</span><span><strong>Seller's Delivery Service</strong><small>{sellerDeliveryAvailable === false ? 'Unavailable: at least one seller in your order has not enabled this service' : sellerDeliveryAvailable ? 'Delivered by the seller' : 'Checking seller availability...'}</small></span><b>{quoteLoading ? 'Calculating...' : quote && deliveryMethod === 'SELLER_DELIVERY' ? peso(quote.shipping) : 'Varies'}</b>
                            </label>
                            <label className={`buyer-checkout-choice${deliveryMethod === 'STANDARD_DELIVERY' ? ' selected' : ''}`}>
                                <input type="radio" name="delivery-method" checked={deliveryMethod === 'STANDARD_DELIVERY'} disabled={!availableDeliveryMethods.includes('STANDARD_DELIVERY')} onChange={() => setDeliveryMethod('STANDARD_DELIVERY')} />
                                <span className="buyer-checkout-choice-mark" aria-hidden="true">➜</span><span><strong>Standard Delivery</strong><small>Regular delivery service (3-5 business days)</small></span><b>{quoteLoading ? 'Calculating...' : quote ? peso(quote.shipping) : 'Varies'}</b>
                            </label>
                        </fieldset>
                        {requiredAddress && <div className="buyer-checkout-delivery-notes">
                            <label className="buyer-checkout-form-field">Delivery Notes (Optional)<textarea value={shippingAddress.delivery_notes ?? ''} onChange={(event) => updateAddress('delivery_notes', event.target.value)} placeholder="Add any special instructions for delivery..." rows={3} /></label>
                            {deliveryMethod === 'STANDARD_DELIVERY' && <p className="buyer-checkout-hint">Your order will be delivered within 3-5 business days. Delivery fee is calculated automatically from the seller's and your pinned locations.</p>}
                            {deliveryMethod === 'SELLER_DELIVERY' && <p className="buyer-checkout-hint">The delivery fee is calculated automatically from the seller's and your pinned locations.</p>}
                        </div>}
                        {requiredAddress && quote && Object.entries(quote.delivery_distances_km ?? {}).map(([sellerId, distance]) => (
                            <p className="buyer-checkout-hint" key={sellerId}>
                                Seller {sellerId} route: {Number(distance).toFixed(2)} km
                                {quote.delivery_distance_methods[sellerId] === 'OSRM_BARANGAY_ESTIMATE'
                                    ? ' (barangay-level road distance estimate)'
                                    : ' (OSRM road route)'}
                            </p>
                        ))}
                    </section>
                </div>
            </section>
            <aside className="buyer-checkout-summary">
                <p className="eyebrow">Order Summary</p><h2>Review your livestock and total</h2>
                <h3>Your livestock</h3>
                <div className="buyer-checkout-summary-items">{items.map((item) => <article key={item.listing_id}>
                    <span className="buyer-checkout-item-image">{item.image_url ? <img src={item.image_url} alt="" /> : item.name.slice(0, 1)}</span>
                    <span className="buyer-checkout-item-name"><strong>{item.name}</strong>{item.original_unit_price !== undefined && <small className="checkout-promotion-note">{item.promotion_name} · <del>{peso(item.original_unit_price)}</del> Save {peso(item.original_unit_price - item.unit_price)} per unit</small>}<small>Price: {peso(item.unit_price)} / {item.pricing_type === 'PER_KILO' ? 'kg' : 'head'}</small><label className="buyer-checkout-quantity">Select {item.pricing_type === 'PER_KILO' ? 'kilograms' : 'number of animals'}                    <span><input type="number" name={`quantity_${item.listing_id}`} min={1} max={item.available_quantity} step={1} value={quantityDrafts[item.listing_id] ?? (item.quantity > 0 ? String(item.quantity) : '')} onChange={(event) => updateQuantity(item, event.target.value)} onBlur={() => finishQuantityEdit(item)} aria-label={`Select ${item.pricing_type === 'PER_KILO' ? 'kilograms' : 'number of animals'} for ${item.name}`} aria-invalid={Boolean(quantityDraftError(quantityDrafts[item.listing_id], item.available_quantity))} aria-describedby={quantityDraftError(quantityDrafts[item.listing_id], item.available_quantity) ? `quantity-error-${item.listing_id}` : undefined} />{item.pricing_type === 'PER_KILO' ? 'kg' : 'head'}</span>
                    {quantityDraftError(quantityDrafts[item.listing_id], item.available_quantity) && <small id={`quantity-error-${item.listing_id}`} className="field-error" role="status">{quantityDraftError(quantityDrafts[item.listing_id], item.available_quantity)}</small>}</label><small>{item.quantity} × {peso(item.unit_price)} = {peso(item.quantity * item.unit_price)}</small></span>
                    <strong>{peso(item.quantity * item.unit_price)}</strong>
                </article>)}</div>
                {Array.from(new Set(items.map((item) => item.seller_id).filter((sellerId) => sellerId > 0))).map((sellerId) => <label className="buyer-checkout-form-field buyer-checkout-voucher" key={sellerId}>
                    Seller {sellerId} voucher code
                    <input
                        autoComplete="off"
                        maxLength={40}
                        value={voucherCodes[sellerId] ?? ''}
                        onChange={(event) => setVoucherCodes((current) => ({ ...current, [sellerId]: event.target.value }))}
                        placeholder="Enter shop voucher"
                    />
                </label>)}
                <h3 className="buyer-checkout-summary-heading">Order Summary</h3>
                <div className="buyer-checkout-total-row"><span>Subtotal</span><strong>{peso(quote?.subtotal ?? subtotal)}</strong></div>
                {quote && Number(quote.discount) > 0 && <div className="buyer-checkout-total-row"><span>Seller vouchers</span><strong>−{peso(quote.discount)}</strong></div>}
                <div className="buyer-checkout-total-row"><span>Shipping</span><strong>{deliveryMethod === 'SELF_PICKUP' ? 'FREE' : quoteLoading ? 'Calculating...' : quote ? peso(quote.shipping) : '—'}</strong></div>
                {quote && Number(quote.fees) > 0 && <div className="buyer-checkout-total-row"><span>Taxes &amp; service fees</span><strong>{peso(quote.fees)}</strong></div>}
                <div className="buyer-checkout-total-row buyer-checkout-grand-total"><span>Total Amount</span><strong>{peso(quote?.total ?? subtotal)}</strong></div>
                {requiredAddress && <p className="buyer-checkout-hint">Delivery fee uses the configured Farmgate fee rules applied to the OSRM road distance.</p>}
                {quoteUpdateNotice && <p className="buyer-checkout-hint" role="status">{quoteUpdateNotice}</p>}
                <p className="buyer-checkout-included">Includes all applicable taxes and fees</p>
                {error && <p className="buyer-checkout-error" role="alert">{error}</p>}
                <button className="buyer-checkout-primary buyer-checkout-submit" type="button" disabled={submitting || quoteLoading || !quote || (requiredAddress && !locationConfirmed)} onClick={placeOrder}>{submitting ? 'Processing checkout...' : paymentMethod === 'COD' ? 'Place Order (COD)' : `Place order · ${paymentOptions.find((option) => option.value === paymentMethod)?.title}`}</button>
            </aside>
        </div>}
    </main>;
}
