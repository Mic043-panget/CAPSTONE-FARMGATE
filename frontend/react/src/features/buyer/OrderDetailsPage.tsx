import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import api from '../../lib/api';
import type { User } from '../../shared/types';
import { OrderRouteMap } from './OrderRouteMap';
import { DeliveryTrackingPanel } from '../shared/DeliveryTrackingPanel';
import { OrderCasePanel } from './OrderCasePanel';
import { OrderPickupMap } from './OrderPickupMap';
import { PrivateFileViewer } from '../shared/PrivateFileViewer';
import { useAccessibleDialog } from '../../shared/hooks/useAccessibleDialog';
import { ViewDetailsAction } from '../../shared/components/Button';
import { downloadReceipt } from '../../shared/downloadReceipt';
import { confirmAction, showSuccess } from '../../lib/alerts';
import { FileDropzone } from '../../shared/components/FileDropzone';
import { ImageUploadPreview, IMAGE_UPLOAD_HINT, imageUploadError } from '../../shared/components/ImageUploadPreview';

type PaymentProof = {
    id: number;
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
    submitted_at: string;
    reviewed_at?: string | null;
    rejection_reason?: string | null;
    image_url: string;
};

type OrderFulfillment = {
    status: string;
    seller_delivery_started_at?: string | null;
    handed_over_at?: string | null;
    recipient_name?: string | null;
    proof_captured_at?: string | null;
    proof_recorded_at?: string | null;
    proof_url?: string | null;
    proof_mime_type?: string | null;
    delivery_notes?: string | null;
    has_open_complaint?: boolean;
    buyer_can_confirm_receipt?: boolean;
    buyer_can_report_issue?: boolean;
};

type OrderDetails = {
    id: number;
    seller_id: number;
    order_reference: string;
    payment_reference?: string;
    status: string;
    total_amount: string;
    payment_method?: string | null;
    payment_status?: string | null;
    payment_qr_url?: string | null;
    payment_proof?: PaymentProof | null;
    cod_payment?: {
        amount_due: string;
        status: string;
        collection_status: string | null;
        remittance_status: string | null;
    } | null;
    subtotal_amount?: string;
    delivery_fee?: string;
    delivery_distance_km?: number | string | null;
    delivery_distance_method?: 'OSRM_ROAD_ROUTE' | 'OSRM_BARANGAY_ESTIMATE' | null;
    platform_fee?: string;
    order_processing_fee?: string;
    transaction_fee?: string;
    payment_processing_fee?: string;
    buyer_service_fee?: string;
    discount_amount?: string;
    delivery_method?: string;
    fulfillment?: OrderFulfillment | null;
    seller_cash_collection?: {
        amount_cents: number;
        reference: string;
        settlement_status: string;
        collected_at: string;
    } | null;
    created_at: string;
    updated_at: string;
    status_history?: { id: number; to_status: string; reason?: string | null; actor?: { name: string } | null; created_at: string }[];
    activities?: { id: number; actor?: { name: string } | null; activity_key: string; details: string; created_at: string }[];
    shipping_address?: {
        recipient_name?: string;
        street_address?: string;
        address_line2?: string | null;
        phone_number?: string | null;
        barangay?: string;
        city_municipality?: string;
        province?: string;
        postal_code?: string;
        latitude?: number | string | null;
        longitude?: number | string | null;
    } | null;
    seller_location_snapshot?: {
        business_name?: string | null;
        address?: string | null;
        pickup_barangay?: string | null;
        pickup_city_municipality?: string | null;
        pickup_province?: string | null;
        pickup_instructions?: string | null;
        latitude?: number | string | null;
        longitude?: number | string | null;
    } | null;
    seller?: {
        id: number;
        name: string;
        seller_profile?: {
            latitude: number | string | null;
            longitude: number | string | null;
            address?: string | null;
        } | null;
    } | null;
    delivery?: {
        id: number;
        delivery_reference: string;
        status: string;
        pickup_latitude?: number | null;
        pickup_longitude?: number | null;
        status_history?: { id: number; from_status: string | null; to_status: string; reason?: string | null; actor?: { name: string } | null; created_at: string }[];
    } | null;
    items: {
        id: number;
        quantity: number;
        unit_price: string;
        total_amount: string;
        pricing_type: 'PER_KILO' | 'PER_HEAD';
        listing?: {
            id: number;
            name: string;
            category?: { name: string; reference_code: string } | null;
            images?: { id: number; url: string; alt_text?: string | null }[];
        } | null;
    }[];
};

function formatAmount(amount: string | number | undefined): string {
    return Number(amount ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function positiveAmount(amount: string | number | undefined): boolean {
    const value = Number(amount ?? 0);
    return Number.isFinite(value) && value > 0;
}

function paymentMethodLabel(method: string | null | undefined): string {
    return ({
        COD: 'Cash on Delivery (COD)',
        GCASH: 'GCash',
        QRPH: 'QR Ph',
        CARD: 'Debit/Credit Card (legacy)',
        GOOGLE_PAY: 'Google Pay (legacy)',
    } as Record<string, string>)[method ?? ''] ?? method?.replaceAll('_', ' ') ?? 'Not specified';
}

function paymentStatusLabel(status: string | null | undefined): string {
    return ({
        PAID: 'Paid',
        UNPAID: 'Not paid',
        PENDING: 'Payment pending',
        FAILED: 'Payment failed',
        AWAITING_CONFIRMATION: 'Awaiting Farmgate confirmation',
    } as Record<string, string>)[status ?? ''] ?? status?.replaceAll('_', ' ') ?? 'Not available';
}

function formatCoordinates(latitude: number | string | null | undefined, longitude: number | string | null | undefined): string | null {
    if (latitude === null || latitude === undefined || longitude === null || longitude === undefined) return null;
    const lat = Number(latitude);
    const lng = Number(longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : null;
}

export function OrderDetailsPage({ orderId, user, onBack, onChatWithSeller, onOpenSeller, onError }: {
    orderId: number;
    user: User;
    onBack: () => void;
    onChatWithSeller: (sellerId: number) => void;
    onOpenSeller: (sellerId: number) => void;
    onError: (message: string) => void;
}) {
    const [order, setOrder] = React.useState<OrderDetails | null>(null);
    const [loading, setLoading] = React.useState(true);
    const [requestingUpdate, setRequestingUpdate] = React.useState(false);
    const [updateRequested, setUpdateRequested] = React.useState(false);
    const [receiptOpen, setReceiptOpen] = React.useState(false);
    const receiptDialogRef = useAccessibleDialog<HTMLElement>(receiptOpen, () => setReceiptOpen(false));
    const [deliveryCode, setDeliveryCode] = React.useState<{ code: string } | null>(null);
    const [deliveryCodeLoading, setDeliveryCodeLoading] = React.useState(false);
    const [confirmingReceipt, setConfirmingReceipt] = React.useState(false);
    const [paymentProofFile, setPaymentProofFile] = React.useState<File | null>(null);
    const [paymentProofSubmitting, setPaymentProofSubmitting] = React.useState(false);

    React.useEffect(() => {
        let active = true;
        setOrder(null);
        setLoading(true);
        setPaymentProofFile(null);
        api.get<{ order: OrderDetails }>(`/api/orders/${orderId}`)
            .then((response) => {
                if (active) setOrder(response.data.order);
            })
            .catch((requestError: any) => {
                if (!active) return;
                const message = requestError.userMessage ?? requestError.response?.data?.message ?? 'Order details could not be loaded.';
                onError(message);
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => { active = false; };
    }, [onError, orderId]);

    React.useEffect(() => {
        if (!receiptOpen) return undefined;
        const previousOverflow = document.body.style.overflow;
        document.body.classList.add('printing-order-receipt');
        document.body.style.overflow = 'hidden';

        return () => {
            document.body.classList.remove('printing-order-receipt');
            document.body.style.overflow = previousOverflow;
        };
    }, [receiptOpen]);

    async function requestOrderUpdate() {
        if (!order || requestingUpdate) return;
        setRequestingUpdate(true);
        try {
            await api.post(`/api/orders/${order.id}/request-update`);
            setUpdateRequested(true);
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The seller could not be notified.');
        } finally {
            setRequestingUpdate(false);
        }
    }

    async function issueDeliveryCode() {
        if (!order || deliveryCodeLoading) return;
        setDeliveryCodeLoading(true);
        try {
            const response = await api.post<{ code: string }>(`/api/orders/${order.id}/delivery-code`);
            setDeliveryCode(response.data);
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The delivery QR code could not be issued.');
        } finally {
            setDeliveryCodeLoading(false);
        }
    }

    async function refreshOrder(): Promise<void> {
        try {
            const response = await api.get<{ order: OrderDetails }>(`/api/orders/${orderId}`);
            setOrder(response.data.order);
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Order details could not be refreshed.');
        }
    }

    async function submitPaymentProof() {
        if (!order || !paymentProofFile || paymentProofSubmitting) return;
        const validationError = imageUploadError(paymentProofFile);
        if (validationError) {
            onError(validationError);
            return;
        }
        setPaymentProofSubmitting(true);
        try {
            const data = new FormData();
            data.set('proof', paymentProofFile);
            const response = await api.post<{ payment_proof: PaymentProof }>(`/api/orders/${order.id}/payment-proofs`, data);
            setOrder((current) => current ? { ...current, payment_proof: response.data.payment_proof } : current);
            setPaymentProofFile(null);
            showSuccess('Payment proof submitted. The seller must verify receipt before the order can proceed.');
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Payment proof could not be submitted.');
            await refreshOrder();
        } finally {
            setPaymentProofSubmitting(false);
        }
    }

    async function confirmReceipt() {
        if (!order?.fulfillment?.buyer_can_confirm_receipt || confirmingReceipt) return;
        try {
            const confirmed = await confirmAction({
                title: 'Confirm you received this order?',
                text: 'Only confirm after you have physically received and inspected the livestock. This completes the order.',
                confirmText: 'Confirm receipt',
            });
            if (!confirmed) return;
        } catch {
            onError('The confirmation dialog could not be opened. Try again.');
            return;
        }

        setConfirmingReceipt(true);
        try {
            await api.post(`/api/orders/${order.id}/confirm-receipt`);
            showSuccess('Receipt confirmed. The order is complete.');
            await refreshOrder();
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Receipt could not be confirmed.');
            await refreshOrder();
        } finally {
            setConfirmingReceipt(false);
        }
    }

    const deliveryAddressText = order?.shipping_address
        ? [order.shipping_address.street_address, order.shipping_address.address_line2, order.shipping_address.barangay, order.shipping_address.city_municipality, order.shipping_address.province, order.shipping_address.postal_code].filter(Boolean).join(', ')
        : '';
    const buyerCoordinates = formatCoordinates(order?.shipping_address?.latitude, order?.shipping_address?.longitude);
    const deliveryAddress = deliveryAddressText || (buyerCoordinates ? `Pinned buyer location (${buyerCoordinates})` : 'No buyer delivery address was saved for this order.');
    const sellerLatitude = order?.seller_location_snapshot?.latitude ?? order?.delivery?.pickup_latitude ?? order?.seller?.seller_profile?.latitude ?? null;
    const sellerLongitude = order?.seller_location_snapshot?.longitude ?? order?.delivery?.pickup_longitude ?? order?.seller?.seller_profile?.longitude ?? null;
    const sellerCoordinates = formatCoordinates(sellerLatitude, sellerLongitude);
    const sellerAddress = order?.seller_location_snapshot?.address
        || [order?.seller_location_snapshot?.pickup_barangay, order?.seller_location_snapshot?.pickup_city_municipality, order?.seller_location_snapshot?.pickup_province].filter(Boolean).join(', ')
        || order?.seller?.seller_profile?.address;
    const sellerPickupInstructions = order?.seller_location_snapshot?.pickup_instructions;
    const distanceDescription = order?.delivery_distance_method === 'OSRM_BARANGAY_ESTIMATE'
        ? 'barangay-level road distance estimate'
        : order?.delivery_distance_method === 'OSRM_ROAD_ROUTE'
            ? 'OSRM road route'
            : 'Distance method not recorded';
    const displayOrderStatus = order?.delivery?.status === 'DELIVERED'
        ? 'Delivered'
        : order?.delivery_method === 'SELLER_DELIVERY' && order.fulfillment?.status === 'OUT_FOR_DELIVERY'
            ? 'Seller Delivery in Progress'
            : order?.delivery_method === 'SELF_PICKUP' && order?.fulfillment?.status === 'AWAITING_BUYER_CONFIRMATION'
                ? 'Awaiting Receipt Confirmation'
                : order?.delivery_method === 'SELLER_DELIVERY' && order?.fulfillment?.status === 'AWAITING_BUYER_CONFIRMATION'
                    ? 'Delivered · Awaiting Confirmation'
                    : order?.status === 'FULFILLING'
                        ? 'On the Way'
            : order?.status.replaceAll('_', ' ');
    const historyEntries = [
        ...(order?.status_history ?? []).map((entry) => ({
            key: `order-${entry.id}`,
            title: `Order ${entry.to_status.replaceAll('_', ' ').toLowerCase()}`,
            details: entry.reason ?? '',
            actor: entry.actor?.name ?? 'FARMGATE',
            created_at: entry.created_at,
        })),
        ...(order?.delivery?.status_history ?? []).map((entry) => ({
            key: `delivery-${entry.id}`,
            title: `Delivery ${entry.to_status.replaceAll('_', ' ').toLowerCase()}`,
            details: entry.reason ?? '',
            actor: entry.actor?.name ?? 'FARMGATE',
            created_at: entry.created_at,
        })),
        ...(order?.activities ?? []).map((activity) => ({
            key: `activity-${activity.id}`,
            title: activity.activity_key.replaceAll('_', ' ').toLowerCase(),
            details: activity.details,
            actor: activity.actor?.name ?? 'FARMGATE',
            created_at: activity.created_at,
        })),
    ].sort((first, second) => Date.parse(second.created_at) - Date.parse(first.created_at));

    return <main className="buyer-order-details-page" aria-labelledby="buyer-order-details-title">
        <button className="buyer-order-back" type="button" onClick={onBack}>← Back to my orders</button>
        {loading ? <p className="buyer-orders-loading" role="status">Loading order details...</p> : !order ? <section className="buyer-orders-empty"><h1>Order unavailable</h1><p>This order could not be loaded.</p><button type="button" onClick={onBack}>Return to my orders</button></section> : <>
            <header className="buyer-order-details-page-heading">
                <div><p className="eyebrow">Order details</p><h1 id="buyer-order-details-title" className="allow-text-selection">Order {order.order_reference}</h1><time dateTime={order.created_at}>{new Date(order.created_at).toLocaleString()}</time></div>
                <span className={`buyer-order-status status-${(displayOrderStatus ?? order.status).toLowerCase().replaceAll(' ', '_')}`}>{displayOrderStatus}</span>
            </header>
            <div className="buyer-order-details-grid">
                <section><h2>Livestock</h2><ul>{order.items.map((item) => <li key={item.id}><span>{item.quantity} {item.pricing_type === 'PER_KILO' ? 'kg' : 'head'} × {item.listing?.name ?? 'Removed listing'} · PHP {formatAmount(item.unit_price)} each</span><strong>PHP {formatAmount(item.total_amount)}</strong></li>)}</ul></section>
                <section><h2>Order cost</h2><dl><div><dt>Livestock total</dt><dd>PHP {formatAmount(order.subtotal_amount ?? order.total_amount)}</dd></div><div><dt>Shipping</dt><dd>PHP {formatAmount(order.delivery_fee)}</dd></div>{order.delivery_distance_km !== null && order.delivery_distance_km !== undefined && <div><dt>Delivery distance</dt><dd>{Number(order.delivery_distance_km).toFixed(2)} km · {distanceDescription}</dd></div>}<div className="buyer-order-grand-total"><dt>Total</dt><dd>PHP {formatAmount(order.total_amount)}</dd></div></dl></section>
                {!order.cod_payment && <section aria-labelledby="buyer-order-payment-title">
                    <h2 id="buyer-order-payment-title">Payment</h2>
                    <dl>
                        <div><dt>Payment method</dt><dd>{paymentMethodLabel(order.payment_method)}</dd></div>
                        <div><dt>Payment status</dt><dd>{paymentStatusLabel(order.payment_status)}</dd></div>
                    </dl>
                </section>}
            </div>
            {order.cod_payment && <section className="buyer-order-cod-payment" aria-labelledby="buyer-order-cod-payment-title">
                <h2 id="buyer-order-cod-payment-title">Cash on delivery payment</h2>
                <dl>
                    <div><dt>Amount due</dt><dd>PHP {formatAmount(order.cod_payment.amount_due)}</dd></div>
                    <div><dt>Buyer payment</dt><dd>{paymentStatusLabel(order.cod_payment.status)}</dd></div>
                    {order.cod_payment.collection_status && <div><dt>Rider collection</dt><dd>{order.cod_payment.collection_status.replaceAll('_', ' ')}</dd></div>}
                    {order.cod_payment.remittance_status && <div><dt>Farmgate remittance</dt><dd>{order.cod_payment.remittance_status.replaceAll('_', ' ')}</dd></div>}
                </dl>
                {order.cod_payment.status === 'AWAITING_CONFIRMATION' && <p>Cash collection or uploaded proof is not payment confirmation. Farmgate will update this status after the remittance is verified.</p>}
            </section>}
            {order.payment_method && order.payment_method !== 'COD' && <section className="buyer-order-manual-payment" aria-labelledby="buyer-order-manual-payment-title">
                <h2 id="buyer-order-manual-payment-title">Seller QR payment</h2>
                {order.payment_status === 'PAID'
                    ? <p role="status">This order is marked paid and can proceed.</p>
                    : order.payment_qr_url
                        ? <>
                            <p>Pay the exact order total to the seller using the QR saved for this order. Check the recipient and amount in your wallet before confirming the transfer.</p>
                            <img className="buyer-order-payment-qr" src={order.payment_qr_url} alt={`${paymentMethodLabel(order.payment_method)} code for this seller order`} />
                            {order.payment_proof && <>
                                <p role="status">Proof status: <strong>{order.payment_proof.status.replaceAll('_', ' ')}</strong></p>
                                <PrivateFileViewer url={order.payment_proof.image_url} fileName={`farmgate-payment-proof-${order.order_reference}`} title="Your submitted payment proof" />
                                {order.payment_proof.rejection_reason && <p className="buyer-order-payment-rejection">Seller note: {order.payment_proof.rejection_reason}</p>}
                            </>}
                            {order.payment_status === 'PENDING' && order.status === 'PENDING_CONFIRMATION' && order.payment_proof?.status !== 'PENDING' && order.payment_proof?.status !== 'APPROVED' && <>
                                <FileDropzone
                                    label="Upload payment receipt or transfer proof"
                                    accept="image/jpeg,image/png,image/webp"
                                    disabled={paymentProofSubmitting}
                                    onFiles={(files) => setPaymentProofFile(files[0] ?? null)}
                                    helperText={IMAGE_UPLOAD_HINT}
                                />
                                {paymentProofFile && <ImageUploadPreview file={paymentProofFile} alt="Selected payment proof preview" />}
                                <button className="buyer-order-receipt-done" type="button" disabled={!paymentProofFile || paymentProofSubmitting} onClick={() => void submitPaymentProof()}>
                                    {paymentProofSubmitting ? 'Submitting proof...' : 'Submit payment proof'}
                                </button>
                            </>}
                            {order.payment_proof?.status === 'PENDING' && <p>Wait for the seller to verify the payment. Do not submit a second transfer or proof while this review is pending.</p>}
                        </>
                        : <p>This order predates seller QR payments. Do not send another payment. Contact the seller or Farmgate support to reconcile the existing payment record.</p>}
            </section>}
            <div className="buyer-order-details-grid">
                <section><h2>Customer details</h2><p>{order.shipping_address?.recipient_name ?? user.name}</p><p>{user.email}</p><p>{order.shipping_address?.phone_number ?? user.phone_number ?? 'Phone not provided'}</p></section>
            </div>
            <section className="buyer-order-addresses allow-text-selection" aria-label="Seller and buyer shipping addresses">
                <article className="buyer-order-address-card">
                    <p className="eyebrow">From</p>
                    <h2>{order.delivery_method === 'SELF_PICKUP' ? 'Seller pickup location' : 'Seller location'}</h2>
                    <p className="buyer-order-address-name">{order.seller?.name ?? 'Seller'}</p>
                    {order.seller?.id && <button className="seller-shop-inline-link" type="button" onClick={() => { if (order.seller) onOpenSeller(order.seller.id); }}>Visit seller farm</button>}
                    <p>{sellerAddress || 'Pickup address not provided; use the seller pin on the map if available.'}</p>
                    {sellerCoordinates && <p className="buyer-order-address-coordinates">Pinned location: {sellerCoordinates}</p>}
                    {order.delivery_method === 'SELF_PICKUP' && sellerPickupInstructions && <p><strong>Pickup instructions:</strong> {sellerPickupInstructions}</p>}
                </article>
                {order.delivery_method === 'SELF_PICKUP' ? <article className="buyer-order-address-card">
                    <p className="eyebrow">Collection</p>
                    <h2>Buyer pickup</h2>
                    <p>The buyer collects this order from the seller's saved pickup location.</p>
                    <p>Contact: {order.shipping_address?.phone_number ?? user.phone_number ?? 'Not provided'}</p>
                </article> : <article className="buyer-order-address-card">
                    <p className="eyebrow">To</p>
                    <h2>Buyer shipping address</h2>
                    {order.shipping_address ? <>
                        <p className="buyer-order-address-name">{order.shipping_address.recipient_name ?? user.name}</p>
                        {deliveryAddressText && <p>{deliveryAddressText}</p>}
                        {!deliveryAddressText && buyerCoordinates && <p>Street address not provided; use this pinned delivery location.</p>}
                        {order.shipping_address.phone_number && <p>Phone: {order.shipping_address.phone_number}</p>}
                        {buyerCoordinates && <p className="buyer-order-address-coordinates">Pinned location: {buyerCoordinates}</p>}
                    </> : <p>No buyer location was saved for this order.</p>}
                </article>}
            </section>
            <section className="buyer-order-actions" aria-label="Order actions">
                <button type="button" onClick={() => void requestOrderUpdate()} disabled={requestingUpdate || updateRequested}>{requestingUpdate ? 'Requesting update...' : updateRequested ? 'Update requested' : 'Request order update'}</button>
                {order.fulfillment?.buyer_can_confirm_receipt && <button className="buyer-order-confirm-receipt" type="button" disabled={confirmingReceipt} onClick={() => void confirmReceipt()}>{confirmingReceipt ? 'Confirming receipt...' : 'Confirm receipt'}</button>}
                <ViewDetailsAction contextLabel={`receipt for order ${order.order_reference}`} showLabelOnMobile hasPopup="dialog" onClick={() => setReceiptOpen(true)} />
                <button type="button" onClick={() => order.seller?.id && onChatWithSeller(order.seller.id)} disabled={!order.seller?.id}>Chat with seller</button>
            </section>
            {order.fulfillment && <section className="buyer-order-cod-payment" aria-labelledby="buyer-order-fulfillment-title">
                <h2 id="buyer-order-fulfillment-title">Direct fulfillment</h2>
                <dl>
                    <div><dt>Fulfillment status</dt><dd>{order.fulfillment.status.replaceAll('_', ' ')}</dd></div>
                    {order.fulfillment.seller_delivery_started_at && <div><dt>Seller delivery started</dt><dd>{new Date(order.fulfillment.seller_delivery_started_at).toLocaleString()}</dd></div>}
                    {order.fulfillment.handed_over_at && <div><dt>Handover recorded</dt><dd>{new Date(order.fulfillment.handed_over_at).toLocaleString()}</dd></div>}
                    {order.fulfillment.recipient_name && <div><dt>Received by</dt><dd>{order.fulfillment.recipient_name}</dd></div>}
                </dl>
                {order.fulfillment.proof_url && <PrivateFileViewer url={order.fulfillment.proof_url} fileName={`farmgate-seller-delivery-${order.order_reference}`} mimeType={order.fulfillment.proof_mime_type} title="Seller delivery evidence" actionLabel="Show proof" showLabelOnMobile />}
                {order.fulfillment.proof_captured_at && <p>Photo time provided by seller: {new Date(order.fulfillment.proof_captured_at).toLocaleString()}{order.fulfillment.proof_recorded_at ? ` · Submitted ${new Date(order.fulfillment.proof_recorded_at).toLocaleString()}` : ''}</p>}
                {order.fulfillment.delivery_notes && <p>Seller note: {order.fulfillment.delivery_notes}</p>}
                {order.seller_cash_collection && <p>Cash collection {order.seller_cash_collection.reference}: PHP {(order.seller_cash_collection.amount_cents / 100).toFixed(2)} recorded by the seller. Farmgate settlement is marked “requires review”; this is not rider remittance or a seller payout.</p>}
            </section>}
            <OrderCasePanel order={order} onError={onError} onOrderRefresh={() => void refreshOrder()} />
            {!!historyEntries.length && <details className="buyer-order-activity">
                <summary aria-controls="buyer-order-activity-list">
                    <h2 id="buyer-order-activity-title">Order and case history</h2>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </summary>
                <ol id="buyer-order-activity-list">{historyEntries.map((entry) => <li key={entry.key}><strong>{entry.title}</strong>{entry.details && <p>{entry.details}</p>}<small>{entry.actor} · {new Date(entry.created_at).toLocaleString()}</small></li>)}</ol>
            </details>}
            {order.delivery_method === 'STANDARD_DELIVERY' && order.status === 'FULFILLING' && order.delivery && ['PICKED_UP', 'IN_TRANSIT'].includes(order.delivery.status) && <section className="delivery-qr-section" aria-labelledby="buyer-delivery-qr-title">
                <div><p className="eyebrow">Hand-off verification</p><h2 id="buyer-delivery-qr-title">Order QR for the assigned rider</h2><p>This order QR is used at pickup and drop-off. Keep it private; it is valid until delivery is verified or the order is cancelled.</p></div>
                {!deliveryCode ? <button type="button" disabled={deliveryCodeLoading} onClick={() => void issueDeliveryCode()}>{deliveryCodeLoading ? 'Preparing secure QR…' : 'Show order QR'}</button> : <div className="delivery-qr-code"><QRCodeSVG value={deliveryCode.code} size={160} level="M" marginSize={2} aria-label="Order QR for pickup and delivery verification" /><p>Use at pickup and drop-off; valid until delivery is verified or the order is cancelled.</p></div>}
            </section>}
            {updateRequested && <p className="buyer-order-action-status" role="status">The seller was notified. You can request another update after 15 minutes.</p>}
            {order.delivery_method === 'SELF_PICKUP' ? <OrderPickupMap
                sellerName={order.seller?.name ?? 'Seller'}
                latitude={sellerLatitude}
                longitude={sellerLongitude}
                address={sellerAddress}
                instructions={sellerPickupInstructions}
            /> : order.delivery?.id ? <DeliveryTrackingPanel
                deliveryId={order.delivery.id}
                sellerName={order.seller?.name ?? 'Seller'}
                buyerName={order.shipping_address?.recipient_name ?? user.name}
                sellerLatitude={sellerLatitude}
                sellerLongitude={sellerLongitude}
                buyerLatitude={order.shipping_address?.latitude ?? null}
                buyerLongitude={order.shipping_address?.longitude ?? null}
                sellerAddress={sellerAddress}
                buyerAddress={deliveryAddressText || (buyerCoordinates ? 'Pinned delivery location' : null)}
                deliveryMethod={order.delivery_method}
                onStatusChange={(status) => setOrder((current) => {
                    if (!current?.delivery || current.delivery.status === status) return current;
                    return { ...current, delivery: { ...current.delivery, status } };
                })}
            /> : <OrderRouteMap
                sellerName={order.seller?.name ?? 'Seller'}
                buyerName={order.shipping_address?.recipient_name ?? user.name}
                sellerLatitude={sellerLatitude}
                sellerLongitude={sellerLongitude}
                buyerLatitude={order.shipping_address?.latitude ?? null}
                buyerLongitude={order.shipping_address?.longitude ?? null}
                sellerAddress={sellerAddress}
                buyerAddress={deliveryAddressText || (buyerCoordinates ? 'Pinned delivery location' : null)}
                deliveryMethod={order.delivery_method}
            />}
            {receiptOpen && <div className="buyer-order-receipt-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setReceiptOpen(false); }}>
                <section ref={receiptDialogRef} className="buyer-order-receipt" role="dialog" aria-modal="true" aria-labelledby="buyer-order-receipt-title">
                    <button className="buyer-order-receipt-close" type="button" aria-label="Close receipt" onClick={() => setReceiptOpen(false)}>×</button>
                    <p className="eyebrow">FARMGATE · Order receipt</p>
                    <h2 id="buyer-order-receipt-title" className="allow-text-selection">Order {order.order_reference}</h2>
                    <p className="buyer-order-receipt-meta">{new Date(order.created_at).toLocaleString()} · {displayOrderStatus}</p>
                    <p className="buyer-order-receipt-meta allow-text-selection">Payment reference: {order.payment_reference ?? 'Not available'}</p>
                    {order.delivery?.delivery_reference && <p className="buyer-order-receipt-meta receipt-print-exclude allow-text-selection">Delivery reference: {order.delivery.delivery_reference}</p>}
                    <div className="buyer-order-receipt-parties"><div><strong>Seller</strong><span>{order.seller?.name ?? 'Seller'}</span></div><div><strong>Buyer</strong><span>{order.shipping_address?.recipient_name ?? user.name}</span></div></div>
                    <div className="buyer-order-receipt-address"><strong>{order.delivery_method === 'SELF_PICKUP' ? 'Seller pickup location' : 'Seller location'}</strong><span>{sellerAddress || 'Address not provided'}</span></div>
                    <div className="buyer-order-receipt-address"><strong>{order.delivery_method === 'SELF_PICKUP' ? 'Seller pickup location' : 'Buyer shipping address'}</strong><span>{order.delivery_method === 'SELF_PICKUP' ? [sellerAddress, sellerCoordinates ? `Pinned location: ${sellerCoordinates}` : null, sellerPickupInstructions ? `Instructions: ${sellerPickupInstructions}` : null].filter(Boolean).join(' · ') || 'Seller pickup location not provided' : deliveryAddress}</span></div>
                    <dl className="buyer-order-receipt-payment">
                        <div><dt>Payment method</dt><dd>{paymentMethodLabel(order.payment_method)}</dd></div>
                        <div><dt>Payment status</dt><dd>{paymentStatusLabel(order.cod_payment?.status ?? order.payment_status)}</dd></div>
                        {order.cod_payment && <div><dt>COD amount due</dt><dd>PHP {formatAmount(order.cod_payment.amount_due)}</dd></div>}
                    </dl>
                    <table className="buyer-order-receipt-items">
                        <thead><tr><th scope="col">Livestock</th><th scope="col">Unit price</th><th scope="col">Line total</th></tr></thead>
                        <tbody>{order.items.map((item) => <tr key={item.id}>
                            <td>{item.quantity.toLocaleString()} {item.pricing_type === 'PER_KILO' ? 'kg' : 'head'} × {item.listing?.name ?? 'Removed listing'}<br /><small>Category: {item.listing?.category?.name ?? 'Unavailable'} ({item.listing?.category?.reference_code ?? 'OT'})</small></td>
                            <td>PHP {formatAmount(item.unit_price)} / {item.pricing_type === 'PER_KILO' ? 'kg' : 'head'}</td>
                            <td>PHP {formatAmount(item.total_amount)}</td>
                        </tr>)}</tbody>
                    </table>
                    <dl className="buyer-order-receipt-totals">
                        <div><dt>Livestock total</dt><dd>PHP {formatAmount(order.subtotal_amount ?? order.total_amount)}</dd></div>
                        {positiveAmount(order.delivery_fee) && <div><dt>{order.delivery_method === 'SELF_PICKUP' ? 'Pickup fee' : 'Delivery fee'}</dt><dd>PHP {formatAmount(order.delivery_fee)}</dd></div>}
                        {order.delivery_distance_km !== null && order.delivery_distance_km !== undefined && <div><dt>Delivery distance</dt><dd>{Number(order.delivery_distance_km).toFixed(2)} km · {distanceDescription}</dd></div>}
                        {positiveAmount(order.platform_fee) && <div><dt>Platform fee</dt><dd>PHP {formatAmount(order.platform_fee)}</dd></div>}
                        {positiveAmount(order.order_processing_fee) && <div><dt>Order processing fee</dt><dd>PHP {formatAmount(order.order_processing_fee)}</dd></div>}
                        {positiveAmount(order.transaction_fee) && <div><dt>Transaction fee</dt><dd>PHP {formatAmount(order.transaction_fee)}</dd></div>}
                        {positiveAmount(order.payment_processing_fee) && <div><dt>Payment processing fee</dt><dd>PHP {formatAmount(order.payment_processing_fee)}</dd></div>}
                        {positiveAmount(order.buyer_service_fee) && <div><dt>Buyer service fee</dt><dd>PHP {formatAmount(order.buyer_service_fee)}</dd></div>}
                        {positiveAmount(order.discount_amount) && <div><dt>Discount</dt><dd>− PHP {formatAmount(order.discount_amount)}</dd></div>}
                        <div className="buyer-order-grand-total"><dt>Order total</dt><dd>PHP {formatAmount(order.total_amount)}</dd></div>
                    </dl>
                    <div className="buyer-order-receipt-verification">
                        <QRCodeSVG value={`${window.location.origin}/#verify/${encodeURIComponent(order.order_reference)}`} size={152} level="M" marginSize={2} aria-label={`QR code to verify order ${order.order_reference}`} />
                        <p>Scan to check this order reference.</p>
                        <small>Reference verification does not confirm payment or delivery.</small>
                    </div>
                    <div className="buyer-order-receipt-actions">
                        <button className="buyer-order-receipt-done" type="button" onClick={() => {
                            const receipt = receiptDialogRef.current;
                            if (receipt) downloadReceipt(receipt, `Farmgate_Order_${order.order_reference}.html`);
                        }}>Download receipt (HTML)</button>
                        <button className="buyer-order-receipt-done" type="button" onClick={() => window.print()}>Print / save as PDF</button>
                        <button className="buyer-order-receipt-done" type="button" onClick={() => setReceiptOpen(false)}>Done</button>
                    </div>
                </section>
            </div>}
        </>}
    </main>;
}
