import React from 'react';
import { flushSync } from 'react-dom';
import api, { initializeCsrf } from '../../lib/api';
import { confirmAction, showError, showSuccess } from '../../lib/alerts';
import { Pagination } from '../../shared/components/Pagination';
import { LoadingSkeleton } from '../../shared/components/LoadingSkeleton';
import { ExpandableFilters } from '../../shared/components/ExpandableFilters';
import { QRCodeSVG } from 'qrcode.react';
import { DeliveryTrackingPanel } from '../shared/DeliveryTrackingPanel';
import { FarmgateDetailDialog } from '../shared/FarmgateDetailDialog';
import { downloadReceipt } from '../../shared/downloadReceipt';
import { ViewDetailsAction } from '../../shared/components/Button';
import { ImageUploadPreview, IMAGE_UPLOAD_HINT, imageUploadError } from '../../shared/components/ImageUploadPreview';
import { compressDeliveryProofImage } from '../../shared/imageCompression';
import { PrivateFileViewer } from '../shared/PrivateFileViewer';

type SellerOrder = {
    id: number;
    buyer_id: number;
    order_reference: string;
    payment_reference?: string;
    status: string;
    total_amount: string | number;
    subtotal_amount?: string | number;
    delivery_fee?: string | number;
    platform_fee?: string | number;
    order_processing_fee?: string | number;
    transaction_fee?: string | number;
    payment_processing_fee?: string | number;
    buyer_service_fee?: string | number;
    discount_amount?: string | number;
    delivery_distance_km?: number | string | null;
    delivery_distance_method?: 'OSRM_ROAD_ROUTE' | 'OSRM_BARANGAY_ESTIMATE' | null;
    seller_location_snapshot?: {
        business_name?: string | null;
        address?: string | null;
        latitude?: number | string | null;
        longitude?: number | string | null;
        pickup_barangay?: string | null;
        pickup_city_municipality?: string | null;
        pickup_province?: string | null;
        pickup_instructions?: string | null;
    } | null;
    fulfillment?: {
        status: string;
        seller_delivery_started_at?: string | null;
        handed_over_at?: string | null;
        recipient_name?: string | null;
        proof_captured_at?: string | null;
        proof_recorded_at?: string | null;
        proof_url?: string | null;
        proof_mime_type?: string | null;
        delivery_notes?: string | null;
        seller_can_start_delivery?: boolean;
        seller_can_handover_pickup?: boolean;
        seller_can_submit_delivery_proof?: boolean;
    } | null;
    seller_cash_collection?: {
        amount_cents: number;
        reference: string;
        settlement_status: string;
        collected_at: string;
    } | null;
    delivery_method?: string | null;
    payment_method?: string | null;
    payment_status?: string | null;
    payment_proof?: {
        id: number;
        status: string;
        submitted_at: string;
        reviewed_at?: string | null;
        rejection_reason?: string | null;
        image_url: string;
    } | null;
    shipping_address?: {
        recipient_name?: string;
        phone_number?: string;
        street_address?: string;
        address_line2?: string | null;
        barangay?: string;
        city_municipality?: string;
        province?: string;
        postal_code?: string;
        delivery_notes?: string | null;
        latitude?: number | string | null;
        longitude?: number | string | null;
    } | null;
    created_at: string;
    buyer?: { id: number; name: string } | null;
    items: {
        id: number;
        quantity: number;
        unit_price: string | number;
        total_amount: string | number;
        pricing_type: string;
        listing?: { name: string } | null;
    }[];
    status_history?: {
        id: number;
        from_status?: string | null;
        to_status: string;
        reason?: string | null;
        created_at: string;
        actor?: { name: string } | null;
    }[];
    activities?: { id: number; activity_key: string; details: string; created_at: string; actor?: { name: string } | null }[];
    delivery?: {
        id: number;
        delivery_reference: string;
        status: string;
        rider_id?: number | null;
        assigned_at?: string | null;
        pickup_address?: string | null;
        pickup_latitude?: number | null;
        pickup_longitude?: number | null;
        pickup_verified_at?: string | null;
        rider?: { id: number; name: string } | null;
    } | null;
    seller?: {
        name: string;
        seller_profile?: {
            business_name?: string | null;
            phone?: string | null;
            address?: string | null;
            latitude?: number | string | null;
            longitude?: number | string | null;
        } | null;
    } | null;
};
type SellerDeliveryProfile = {
    latitude: number | null;
    longitude: number | null;
    pickup_location_confirmed: boolean;
    pickup_barangay: string | null;
    pickup_city_municipality: string | null;
    pickup_province: string | null;
    pickup_instructions: string | null;
    seller_delivery_enabled: boolean;
};

function SellerDeliveryAction({ order, onOpen }: { order: SellerOrder; onOpen: (orderId: number) => void }) {
    if (order.delivery_method !== 'SELLER_DELIVERY' || !order.fulfillment) return null;

    return <button
        className="seller-order-delivery-action"
        type="button"
        aria-label={`Open seller delivery for order ${order.order_reference}`}
        title="Delivery"
        onClick={() => onOpen(order.id)}
    >
        <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="7.5" cy="23.5" r="4" /><circle cx="24.5" cy="23.5" r="4" />
            <path d="M7.5 23.5h5l3.2-6.5h4.8l4 6.5h-4.4l-2.4-2.8h-4.3m2.3-3.7-2.2-3h5.4l2.1 3m6.3 6.5 2.2-9m-2.2 0h3.8m-11.2 5.5h3" />
        </svg>
        <span>Delivery</span>
    </button>;
}

const orderStatuses = [
    'PENDING_CONFIRMATION',
    'CONFIRMED',
    'PREPARING',
    'READY_FOR_PICKUP',
    'FULFILLING',
    'COMPLETED',
    'CANCELLED',
    'REJECTED',
];

const ordersPerPage = 10;
type OrderSort = 'newest' | 'oldest' | 'highest-total' | 'lowest-total' | 'status' | 'buyer';
type OrderDateRange = 'all' | '7' | '30' | 'custom';
const activeDeliveryStatuses = ['RIDER_ACCEPTED', 'PICKUP_PENDING', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED'];
const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 });
const textCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

function formatStatus(status: string): string {
    return status.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function displayOrderStatus(order: SellerOrder): string {
    if (order.delivery?.status === 'DELIVERED') return 'Delivered';
    if (order.status === 'FULFILLING') return 'On the Way';
    return formatStatus(order.status);
}

function amount(value: string | number | undefined): string {
    return currency.format(Number(value ?? 0));
}

function hasValidSellerPickupLocation(profile: SellerDeliveryProfile): boolean {
    if (!profile.pickup_location_confirmed || profile.latitude === null || profile.longitude === null) return false;
    return Number.isFinite(profile.latitude) && profile.latitude >= -90 && profile.latitude <= 90
        && Number.isFinite(profile.longitude) && profile.longitude >= -180 && profile.longitude <= 180
        && !(profile.latitude === 0 && profile.longitude === 0);
}

function orderAddress(order: SellerOrder): string {
    if (order.delivery_method === 'SELF_PICKUP') {
        const snapshot = order.seller_location_snapshot;
        return snapshot?.address
            || [snapshot?.pickup_barangay, snapshot?.pickup_city_municipality, snapshot?.pickup_province].filter(Boolean).join(', ')
            || 'Seller pickup location not recorded.';
    }
    const address = order.shipping_address;
    if (!address) return order.delivery_method === 'SELF_PICKUP' ? 'Buyer will pick up' : 'No delivery address was saved.';
    return [
        address.street_address,
        address.address_line2,
        address.barangay,
        address.city_municipality,
        address.province,
        address.postal_code,
    ].filter(Boolean).join(', ') || 'No delivery address was saved.';
}

function OrderSummaryIcon({ kind }: { kind: 'orders' | 'pending' | 'delivery' | 'confirmed' }) {
    return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {kind === 'orders' ? <><path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L21 9H6" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></>
            : kind === 'pending' ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>
                : kind === 'delivery' ? <><path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z" /><circle cx="7.5" cy="18.5" r="1.5" /><circle cx="18" cy="18.5" r="1.5" /></>
                    : <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></>}
    </svg>;
}

function OrderDetailIcon({ kind }: { kind: 'buyer' | 'livestock' | 'date' }) {
    return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {kind === 'buyer' ? <><circle cx="10" cy="6" r="2.5" /><path d="M4.5 16c.4-3 2.2-4.5 5.5-4.5s5.1 1.5 5.5 4.5" /></>
            : kind === 'date' ? <><rect x="3" y="4.5" width="14" height="12" rx="2" /><path d="M6.5 3v3M13.5 3v3M3 8h14" /></>
                : <><path d="M2.5 11.5h2l1.5-3h4l2 2h3l2 2.5v2h-1.5M4.5 15h5" /><circle cx="4" cy="15.5" r="1.3" /><circle cx="14.5" cy="15.5" r="1.3" /><path d="M9 8.5V6.8h3.5l2 2" /></>}
    </svg>;
}

export function SellerOrdersPage({ onNavigationCountsChanged, initialOrderId, initialActionFilter, onInitialOrderHandled, onInitialActionFilterHandled }: {
    onNavigationCountsChanged?: () => Promise<void>;
    initialOrderId?: number | null;
    initialActionFilter?: 'to-confirm' | 'to-prepare' | 'completed' | null;
    onInitialOrderHandled?: () => void;
    onInitialActionFilterHandled?: () => void;
}) {
    const [orders, setOrders] = React.useState<SellerOrder[]>([]);
    const [selectedOrder, setSelectedOrder] = React.useState<SellerOrder | null>(null);
    const [statusFilter, setStatusFilter] = React.useState('');
    const [actionFilter, setActionFilter] = React.useState(initialActionFilter ?? '');
    const [search, setSearch] = React.useState('');
    const [sort, setSort] = React.useState<OrderSort>('newest');
    const [dateRange, setDateRange] = React.useState<OrderDateRange>('all');
    const [dateFrom, setDateFrom] = React.useState('');
    const [dateTo, setDateTo] = React.useState('');
    const [page, setPage] = React.useState(1);
    const [rejectReason, setRejectReason] = React.useState('');
    const [loading, setLoading] = React.useState(true);
    const [detailsLoading, setDetailsLoading] = React.useState(false);
    const [confirming, setConfirming] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState('');
    const [detailsError, setDetailsError] = React.useState('');
    const [fulfillmentError, setFulfillmentError] = React.useState('');
    const [sellerDeliveryModalOnly, setSellerDeliveryModalOnly] = React.useState(false);
    const [pickupCode, setPickupCode] = React.useState<{ code: string } | null>(null);
    const [pickupCodeLoading, setPickupCodeLoading] = React.useState(false);
    const [pickupCodeError, setPickupCodeError] = React.useState('');
    const [sellerDeliveryPhoto, setSellerDeliveryPhoto] = React.useState<File | null>(null);
    const [sellerDeliveryPhotoCompressing, setSellerDeliveryPhotoCompressing] = React.useState(false);
    const [sellerDeliveryRecipient, setSellerDeliveryRecipient] = React.useState('');
    const [sellerDeliveryNotes, setSellerDeliveryNotes] = React.useState('');
    const [sellerPaymentReceived, setSellerPaymentReceived] = React.useState(false);
    const [livestockHandedOver, setLivestockHandedOver] = React.useState(false);
    const [sellerDeliveryProfile, setSellerDeliveryProfile] = React.useState<SellerDeliveryProfile | null>(null);
    const [sellerDeliveryEnabled, setSellerDeliveryEnabled] = React.useState(false);
    const [sellerDeliveryProfileLoading, setSellerDeliveryProfileLoading] = React.useState(true);
    const [sellerDeliverySaving, setSellerDeliverySaving] = React.useState(false);
    const [sellerDeliveryError, setSellerDeliveryError] = React.useState('');
    const sellerReceiptRef = React.useRef<HTMLElement>(null);
    const sellerDeliveryPhotoInputRef = React.useRef<HTMLInputElement>(null);
    const sellerDeliveryPhotoCompressionRef = React.useRef(0);

    const refreshOrders = React.useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const response = await api.get<{ orders: SellerOrder[] }>('/api/orders');
            setOrders(response.data.orders);
            setSelectedOrder((current) => current ? response.data.orders.find((order) => order.id === current.id) ?? null : null);
        } catch (requestError: any) {
            setError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Orders could not be loaded. Try again.');
        } finally {
            setLoading(false);
        }
    }, []);

    React.useEffect(() => {
        void refreshOrders();
    }, [refreshOrders]);

    React.useEffect(() => {
        if (initialActionFilter) onInitialActionFilterHandled?.();
    }, [initialActionFilter, onInitialActionFilterHandled]);

    React.useEffect(() => {
        let active = true;
        api.get<{ profile: SellerDeliveryProfile }>('/api/seller/profile')
            .then((response) => {
                if (!active) return;
                const profile = response.data.profile;
                setSellerDeliveryProfile(profile);
                setSellerDeliveryEnabled(profile.seller_delivery_enabled && hasValidSellerPickupLocation(profile));
            })
            .catch((requestError: any) => {
                if (active) setSellerDeliveryError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Seller delivery availability could not be loaded.');
            })
            .finally(() => {
                if (active) setSellerDeliveryProfileLoading(false);
            });
        return () => { active = false; };
    }, []);

    React.useEffect(() => {
        if (initialOrderId === undefined || initialOrderId === null || loading) return;
        void openOrder(initialOrderId);
        onInitialOrderHandled?.();
    }, [initialOrderId, loading, onInitialOrderHandled]);

    async function openOrder(orderId: number, deliveryModalOnly = false): Promise<boolean> {
        sellerDeliveryPhotoCompressionRef.current += 1;
        setSellerDeliveryModalOnly(deliveryModalOnly);
        setSelectedOrder(orders.find((order) => order.id === orderId) ?? null);
        setPickupCode(null);
        setPickupCodeError('');
        setSellerDeliveryPhoto(null);
        setSellerDeliveryPhotoCompressing(false);
        if (sellerDeliveryPhotoInputRef.current) sellerDeliveryPhotoInputRef.current.value = '';
        setSellerDeliveryRecipient('');
        setSellerDeliveryNotes('');
        setSellerPaymentReceived(false);
        setLivestockHandedOver(false);
        setDetailsLoading(true);
        setDetailsError('');
        setFulfillmentError('');
        try {
            const response = await api.get<{ order: SellerOrder }>(`/api/orders/${orderId}`);
            setSelectedOrder(response.data.order);
            setSellerDeliveryRecipient(response.data.order.shipping_address?.recipient_name ?? response.data.order.buyer?.name ?? '');
            setRejectReason('');
            return true;
        } catch (requestError: any) {
            setDetailsError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Order details could not be loaded.');
            return false;
        } finally {
            setDetailsLoading(false);
        }
    }

    async function reviewPaymentProof(action: 'approve' | 'reject') {
        const proof = selectedOrder?.payment_proof;
        if (!selectedOrder || !proof || proof.status !== 'PENDING' || saving) return;
        if (action === 'approve') {
            let confirmed: boolean;
            try {
                confirmed = await confirmAction({
                    title: 'Confirm QR payment received?',
                    text: 'Approve only after checking your wallet and confirming the full order amount has arrived. This marks the order paid.',
                    confirmText: 'I verified the funds',
                });
            } catch {
                setDetailsError('The confirmation dialog could not be opened. Try again.');
                return;
            }
            if (!confirmed) return;
        }

        let reason: string | undefined;
        if (action === 'reject') {
            try {
                const { default: Swal } = await import('sweetalert2');
                const result = await Swal.fire({
                    title: 'Why are you rejecting this proof?',
                    input: 'textarea',
                    inputLabel: 'Explain what the buyer should correct',
                    inputAttributes: { maxlength: '500', 'aria-label': 'Payment proof rejection reason' },
                    inputValidator: (value) => !value?.trim() || value.trim().length < 8
                        ? 'Enter a clear reason with at least 8 characters.'
                        : undefined,
                    showCancelButton: true,
                    confirmButtonText: 'Reject proof',
                    cancelButtonText: 'Cancel',
                    reverseButtons: true,
                    focusCancel: true,
                    buttonsStyling: false,
                    customClass: {
                        popup: 'farmgate-swal-popup',
                        title: 'farmgate-swal-title',
                        htmlContainer: 'farmgate-swal-text',
                        actions: 'farmgate-swal-actions',
                        confirmButton: 'farmgate-swal-confirm danger',
                        cancelButton: 'farmgate-swal-cancel',
                    },
                });
                if (!result.isConfirmed || typeof result.value !== 'string') return;
                reason = result.value.trim();
            } catch {
                setDetailsError('The rejection dialog could not be opened. Try again.');
                return;
            }
        }

        setSaving(true);
        setDetailsError('');
        try {
            const response = action === 'approve'
                ? await api.post<{ order: SellerOrder }>(`/api/orders/${selectedOrder.id}/payment-proofs/${proof.id}/approve`, { funds_received_confirmed: true })
                : await api.post<{ order: SellerOrder }>(`/api/orders/${selectedOrder.id}/payment-proofs/${proof.id}/reject`, { reason });
            setSelectedOrder((current) => current && response.data.order ? {
                ...current,
                payment_status: response.data.order.payment_status,
                payment_proof: response.data.order.payment_proof,
            } : current);
            showSuccess(action === 'approve' ? 'Payment confirmed. The order can now proceed.' : 'Payment proof rejected. The buyer can submit corrected proof.');
            await refreshOrders();
            await onNavigationCountsChanged?.();
        } catch (requestError: any) {
            const message = requestError.userMessage ?? requestError.response?.data?.message ?? 'Payment proof could not be reviewed.';
            setDetailsError(message);
        } finally {
            setSaving(false);
        }
    }

    function closeOrderModal() {
        sellerDeliveryPhotoCompressionRef.current += 1;
        setSelectedOrder(null);
        setSellerDeliveryModalOnly(false);
        setSellerDeliveryPhoto(null);
        setSellerDeliveryPhotoCompressing(false);
    }

    async function issuePickupCode() {
        if (!selectedOrder || pickupCodeLoading) return;
        setPickupCodeLoading(true);
        setPickupCodeError('');
        try {
            const response = await api.post<{ code: string }>(`/api/orders/${selectedOrder.id}/delivery-code`);
            setPickupCode(response.data);
        } catch (requestError: any) {
            setPickupCodeError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Order QR code could not be issued.');
        } finally {
            setPickupCodeLoading(false);
        }
    }

    async function printReceipt() {
        if (!selectedOrder) return;
        if (canIssuePickupCode) {
            setPickupCodeLoading(true);
            setPickupCodeError('');
            try {
                const response = await api.post<{ code: string }>(`/api/orders/${selectedOrder.id}/delivery-code`);
                flushSync(() => setPickupCode(response.data));
            } catch (requestError: any) {
                const message = requestError.userMessage ?? requestError.response?.data?.message ?? 'A current order QR could not be created, so the receipt was not printed.';
                setPickupCodeError(message);
                setPickupCodeLoading(false);
                return;
            }
            setPickupCodeLoading(false);
        }

        const previousScrollX = window.scrollX;
        const previousScrollY = window.scrollY;
        document.body.classList.add('printing-order-receipt');
        window.scrollTo(0, 0);
        try {
            window.print();
        } finally {
            document.body.classList.remove('printing-order-receipt');
            window.scrollTo(previousScrollX, previousScrollY);
        }
    }

    async function decideOrder(status: 'CONFIRMED' | 'REJECTED' | 'PREPARING' | 'READY_FOR_PICKUP') {
        if (!selectedOrder || saving || confirming) return;
        const reason = rejectReason.trim();
        if (status === 'REJECTED' && !reason) {
            setError('Enter a reason before rejecting this order.');
            return;
        }
        const action = {
            CONFIRMED: { label: 'Accept order', success: 'accepted', question: 'This decision will update the order and notify the buyer.' },
            REJECTED: { label: 'Reject order', success: 'rejected', question: `The buyer will be notified. Reason: ${reason}` },
            PREPARING: { label: 'Start preparing', success: 'moved to Preparing', question: 'This will update the order status and notify the buyer.' },
            READY_FOR_PICKUP: { label: 'Mark Ready for Pickup', success: 'marked Ready for Pickup', question: selectedOrder.delivery_method === 'STANDARD_DELIVERY'
                ? 'This will update the order and begin rider assignment.'
                : 'This will update the order and notify the buyer.' },
        }[status];
        setConfirming(true);
        let confirmed = false;
        try {
            confirmed = await confirmAction({
                title: `${action.label} for ${selectedOrder.order_reference}?`,
                text: action.question,
                confirmText: action.label,
                danger: status === 'REJECTED',
            });
        } catch {
            setError('The confirmation dialog could not be opened. Try the decision again.');
            setConfirming(false);
            return;
        }
        if (!confirmed) {
            setConfirming(false);
            return;
        }
        setConfirming(false);
        setSaving(true);
        setError('');
        const orderId = selectedOrder.id;
        try {
            const response = await api.patch<{
                order: SellerOrder;
                delivery?: SellerOrder['delivery'] | null;
                rider_assignment_warning?: string | null;
            }>(`/api/orders/${orderId}/status`, {
                status,
                ...(status === 'REJECTED' ? { reason } : {}),
            }, { timeout: 20_000 });
            showSuccess(`Order ${selectedOrder.order_reference} ${action.success}.`);
            const assignmentWarning = response.data.rider_assignment_warning;
            setRejectReason('');
            const updatedOrder: SellerOrder = {
                ...selectedOrder,
                ...response.data.order,
                ...(response.data.delivery ? { delivery: response.data.delivery } : {}),
            };
            setSelectedOrder(updatedOrder);
            setOrders((current) => current.map((order) => order.id === orderId ? { ...order, ...response.data.order } : order));
            void onNavigationCountsChanged?.();
            if (assignmentWarning) setError(assignmentWarning);
        } catch (requestError: any) {
            const message = requestError.userMessage
                ?? requestError.response?.data?.message
                ?? (['ECONNABORTED', 'ETIMEDOUT'].includes(requestError.code)
                    ? 'The server did not confirm this update in time. The order may have changed; check its current status before trying again.'
                    : `Could not ${action.label.toLowerCase()} for this order. Refresh and review its current status.`);
            void refreshOrders().then(() => openOrder(orderId));
            setError(message);
        } finally {
            setSaving(false);
        }
    }

    async function retryRiderAssignment() {
        if (!selectedOrder || saving) return;
        setSaving(true);
        setError('');
        try {
            const response = await api.post<{ delivery: { status: string } }>('/api/deliveries/assign', { order_id: selectedOrder.id });
            const waitingForRider = response.data.delivery.status === 'WAITING_FOR_RIDER';
            await refreshOrders();
            await openOrder(selectedOrder.id);
            await onNavigationCountsChanged?.();
            if (waitingForRider) setError('No eligible rider is available yet. The order remains awaiting rider assignment; you can retry later.');
            else showSuccess(`Rider offer updated for ${selectedOrder.order_reference}.`);
        } catch (requestError: any) {
            setError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Rider assignment could not be retried. Please try again.');
        } finally {
            setSaving(false);
        }
    }

    async function toggleSellerDeliveryService() {
        if (!sellerDeliveryProfile || !hasValidSellerPickupLocation(sellerDeliveryProfile) || sellerDeliveryProfileLoading || sellerDeliverySaving) return;
        const nextEnabled = !sellerDeliveryEnabled;
        setSellerDeliverySaving(true);
        setSellerDeliveryError('');
        try {
            await initializeCsrf();
            const response = await api.put<{ profile: SellerDeliveryProfile }>('/api/seller/profile/location', {
                latitude: sellerDeliveryProfile.latitude,
                longitude: sellerDeliveryProfile.longitude,
                pickup_barangay: sellerDeliveryProfile.pickup_barangay,
                pickup_city_municipality: sellerDeliveryProfile.pickup_city_municipality,
                pickup_province: sellerDeliveryProfile.pickup_province,
                pickup_instructions: sellerDeliveryProfile.pickup_instructions,
                seller_delivery_enabled: nextEnabled,
            });
            const updatedProfile = response.data.profile;
            setSellerDeliveryProfile(updatedProfile);
            setSellerDeliveryEnabled(updatedProfile.seller_delivery_enabled && hasValidSellerPickupLocation(updatedProfile));
            showSuccess(updatedProfile.seller_delivery_enabled
                ? 'Seller delivery is now available at checkout.'
                : 'Seller delivery is turned off and unavailable at checkout.');
        } catch (requestError: any) {
            setSellerDeliveryError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Seller delivery availability could not be updated.');
        } finally {
            setSellerDeliverySaving(false);
        }
    }

    function reportFulfillmentError(message: string) {
        setFulfillmentError(message);
        showError(message);
    }

    async function performDirectFulfillmentAction(
        endpoint: string,
        body: FormData | Record<string, boolean> | undefined,
        successMessage: string,
    ): Promise<boolean> {
        if (!selectedOrder || saving) return false;
        const orderId = selectedOrder.id;
        setSaving(true);
        setError('');
        setFulfillmentError('');
        try {
            await api.post(`/api/orders/${orderId}/${endpoint}`, body);
            showSuccess(successMessage);
            await refreshOrders();
            await openOrder(orderId, sellerDeliveryModalOnly);
            await onNavigationCountsChanged?.();
            return true;
        } catch (requestError: any) {
            reportFulfillmentError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The fulfillment update could not be saved.');
            return false;
        } finally {
            setSaving(false);
        }
    }

    async function startSellerDelivery() {
        if (!selectedOrder?.fulfillment?.seller_can_start_delivery || saving) return;
        try {
            const confirmed = await confirmAction({
                title: `Start delivery for ${selectedOrder.order_reference}?`,
                text: 'This records that you have taken responsibility for delivering the order. The buyer will confirm receipt after handover.',
                confirmText: 'Start seller delivery',
            });
            if (!confirmed) return;
        } catch {
            setFulfillmentError('The confirmation dialog could not be opened. Try again.');
            return;
        }
        await performDirectFulfillmentAction('seller-delivery/start', undefined, 'Seller delivery started.');
    }

    async function handOverPickup() {
        if (!selectedOrder?.fulfillment?.seller_can_handover_pickup || saving) return;
        if (selectedOrder.payment_method === 'COD' && !sellerPaymentReceived) {
            setFulfillmentError('Confirm that the buyer paid cash to you before recording pickup.');
            return;
        }
        try {
            const confirmed = await confirmAction({
                title: `Record pickup handover for ${selectedOrder.order_reference}?`,
                text: selectedOrder.payment_method === 'COD'
                    ? 'This records that you handed over the livestock and received the order total in cash. The buyer must still confirm receipt.'
                    : 'This records that you handed over the livestock. The buyer must still confirm receipt.',
                confirmText: 'Record handover',
            });
            if (!confirmed) return;
        } catch {
            setFulfillmentError('The confirmation dialog could not be opened. Try again.');
            return;
        }
        const saved = await performDirectFulfillmentAction('seller-pickup/handover', {
            payment_received: sellerPaymentReceived,
        }, 'Pickup handover recorded.');
        if (saved) setSellerPaymentReceived(false);
    }

    async function submitSellerDeliveryProof(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!selectedOrder?.fulfillment?.seller_can_submit_delivery_proof || saving || sellerDeliveryPhotoCompressing) return;
        if (!sellerDeliveryPhoto) {
            reportFulfillmentError('Choose a delivery photo before submitting proof.');
            return;
        }
        const uploadError = imageUploadError(sellerDeliveryPhoto);
        if (uploadError) {
            reportFulfillmentError(uploadError);
            return;
        }
        if (sellerDeliveryRecipient.trim().length < 2) {
            reportFulfillmentError('Enter the name of the person who received the livestock.');
            return;
        }
        if (!livestockHandedOver) {
            reportFulfillmentError('Confirm that the livestock was physically handed to the buyer or their authorized recipient.');
            return;
        }
        if (selectedOrder.payment_method === 'COD' && !sellerPaymentReceived) {
            reportFulfillmentError('Confirm that you received the cash payment before completing delivery.');
            return;
        }
        try {
            const confirmed = await confirmAction({
                title: `Submit delivery evidence for ${selectedOrder.order_reference}?`,
                text: 'This submits the handover photo and recipient details as private delivery evidence. Confirm only if the livestock was handed over and any COD payment was received.',
                confirmText: 'Submit evidence',
            });
            if (!confirmed) return;
        } catch {
            reportFulfillmentError('The confirmation dialog could not be opened. Try again.');
            return;
        }
        const body = new FormData();
        body.append('photo', sellerDeliveryPhoto);
        body.append('recipient_name', sellerDeliveryRecipient.trim());
        body.append('captured_at', new Date(sellerDeliveryPhoto.lastModified).toISOString());
        body.append('notes', sellerDeliveryNotes.trim());
        body.append('payment_received', sellerPaymentReceived ? '1' : '0');
        body.append('livestock_delivered', '1');
        const saved = await performDirectFulfillmentAction('seller-delivery/proof', body, 'Delivery evidence submitted.');
        if (saved) {
            setSellerDeliveryPhoto(null);
            if (sellerDeliveryPhotoInputRef.current) sellerDeliveryPhotoInputRef.current.value = '';
            setSellerDeliveryNotes('');
            setSellerPaymentReceived(false);
            setLivestockHandedOver(false);
        }
    }

    async function chooseSellerDeliveryPhoto(file: File | null) {
        const requestId = ++sellerDeliveryPhotoCompressionRef.current;
        setSellerDeliveryPhoto(null);
        setSellerDeliveryPhotoCompressing(false);
        if (file) {
            const validationError = imageUploadError(file);
            if (validationError) {
                if (sellerDeliveryPhotoInputRef.current) sellerDeliveryPhotoInputRef.current.value = '';
                setFulfillmentError(validationError);
                showError(validationError);
                return;
            }
        }
        setFulfillmentError('');
        if (!file) return;

        setSellerDeliveryPhotoCompressing(true);
        try {
            const compressedPhoto = await compressDeliveryProofImage(file);
            if (requestId === sellerDeliveryPhotoCompressionRef.current) {
                setSellerDeliveryPhoto(compressedPhoto);
            }
        } catch (compressionError: unknown) {
            if (requestId !== sellerDeliveryPhotoCompressionRef.current) return;
            const message = compressionError instanceof Error
                ? compressionError.message
                : 'The delivery photo could not be compressed. Choose another image and try again.';
            reportFulfillmentError(message);
            if (sellerDeliveryPhotoInputRef.current) sellerDeliveryPhotoInputRef.current.value = '';
        } finally {
            if (requestId === sellerDeliveryPhotoCompressionRef.current) {
                setSellerDeliveryPhotoCompressing(false);
            }
        }
    }

    const filteredOrders = orders.filter((order) => {
        if (statusFilter && order.status !== statusFilter) return false;
        if (actionFilter === 'to-confirm' && order.status !== 'PENDING_CONFIRMATION') return false;
        if (actionFilter === 'to-prepare' && !['CONFIRMED', 'PREPARING'].includes(order.status)) return false;
        if (actionFilter === 'completed' && order.status !== 'COMPLETED') return false;
        const orderDate = new Date(order.created_at);
        if (dateRange === '7' || dateRange === '30') {
            const start = new Date();
            start.setDate(start.getDate() - (Number(dateRange) - 1));
            start.setHours(0, 0, 0, 0);
            if (orderDate < start) return false;
        } else if (dateRange === 'custom') {
            if (dateFrom && orderDate < new Date(`${dateFrom}T00:00:00`)) return false;
            if (dateTo && orderDate >= new Date(`${dateTo}T23:59:59.999`)) return false;
        }
        const query = search.trim().toLocaleLowerCase();
        if (!query) return true;
        return [
            order.order_reference,
            order.buyer?.name,
            order.shipping_address?.recipient_name,
            order.status,
            ...order.items.map((item) => item.listing?.name),
        ].some((value) => value?.toLocaleLowerCase().includes(query));
    });
    const sortedOrders = [...filteredOrders].sort((left, right) => {
        let comparison = 0;
        switch (sort) {
            case 'oldest':
                comparison = Date.parse(left.created_at) - Date.parse(right.created_at);
                break;
            case 'highest-total':
                comparison = Number(right.total_amount) - Number(left.total_amount);
                break;
            case 'lowest-total':
                comparison = Number(left.total_amount) - Number(right.total_amount);
                break;
            case 'status':
                comparison = textCollator.compare(formatStatus(left.status), formatStatus(right.status));
                break;
            case 'buyer':
                comparison = textCollator.compare(
                    left.shipping_address?.recipient_name ?? left.buyer?.name ?? '',
                    right.shipping_address?.recipient_name ?? right.buyer?.name ?? '',
                );
                break;
            case 'newest':
            default:
                comparison = Date.parse(right.created_at) - Date.parse(left.created_at);
                break;
        }

        return comparison || right.id - left.id;
    });
    const lastPage = Math.max(1, Math.ceil(sortedOrders.length / ordersPerPage));
    const visibleOrders = sortedOrders.slice((page - 1) * ordersPerPage, page * ordersPerPage);
    const pendingCount = orders.filter((order) => order.status === 'PENDING_CONFIRMATION').length;
    const deliveredCount = orders.filter((order) =>
        order.delivery?.status === 'DELIVERED'
        || order.status === 'COMPLETED'
        || ((order.delivery_method === 'SELLER_DELIVERY' || order.delivery_method === 'SELF_PICKUP')
            && order.fulfillment?.status === 'AWAITING_BUYER_CONFIRMATION')
    ).length;
    const confirmedCount = orders.filter((order) => order.status === 'CONFIRMED').length;
    const summaryUnavailable = (loading || Boolean(error)) && orders.length === 0;
    React.useEffect(() => {
        if (page > lastPage) setPage(lastPage);
    }, [lastPage, page]);
    const canDecide = selectedOrder?.status === 'PENDING_CONFIRMATION';
    const paymentReady = selectedOrder?.payment_method == null || selectedOrder.payment_method === 'COD' || selectedOrder.payment_status === 'PAID';
    const delivery = selectedOrder?.delivery;
    const riderConfirmed = !!delivery && activeDeliveryStatuses.includes(delivery.status);
    const pickupCodeIsCurrent = pickupCode !== null;
    const canIssuePickupCode = selectedOrder?.delivery_method === 'STANDARD_DELIVERY'
        && ['READY_FOR_PICKUP', 'FULFILLING'].includes(selectedOrder.status)
        && !!delivery
        && ['RIDER_ACCEPTED', 'PICKUP_PENDING', 'PICKED_UP', 'IN_TRANSIT'].includes(delivery.status);
    const shopName = selectedOrder?.seller_location_snapshot?.business_name
        || selectedOrder?.seller?.seller_profile?.business_name
        || selectedOrder?.seller?.name
        || 'Farmgate Seller';
    const shopAddress = selectedOrder?.seller_location_snapshot?.address
        || selectedOrder?.seller?.seller_profile?.address;
    const shopPhone = selectedOrder?.seller?.seller_profile?.phone;
    const sellerDeliveryHasLocation = sellerDeliveryProfile !== null && hasValidSellerPickupLocation(sellerDeliveryProfile);
    const sellerDeliveryButtonLabel = sellerDeliveryProfileLoading
        ? 'Loading seller delivery service'
        : sellerDeliverySaving
            ? 'Saving seller delivery service'
            : `Seller delivery service ${sellerDeliveryEnabled ? 'on' : 'off'}`;
    const directFulfillmentSection = selectedOrder?.fulfillment ? (
        <section id="seller-direct-fulfillment-panel" className="seller-order-direct-fulfillment" aria-labelledby="seller-direct-fulfillment-title" data-status={selectedOrder.fulfillment.status.toLowerCase().replaceAll('_', '-')}>
            {fulfillmentError && <p className="seller-orders-error" role="alert">{fulfillmentError}</p>}
            <header className="seller-order-direct-header">
                <span className="seller-order-direct-header-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m8 16 16-8 16 8v17L24 42 8 33z" /><path d="m8 16 16 8 16-8M24 24v18M17 12l16 8" /><path d="M20 31c2-3 5-3 7 0-2 2-5 2-7 0ZM24 31v4" /></svg></span>
                <div><p>Direct fulfillment</p><h3 id="seller-direct-fulfillment-title">{selectedOrder.delivery_method === 'SELF_PICKUP' ? 'Seller pickup handover' : 'Seller delivery'}</h3></div>
                <svg className="seller-order-direct-farm-art" aria-hidden="true" viewBox="0 0 180 72" fill="none"><path d="M0 56c38-24 75-28 116-12 23 9 44 10 64 1v27H0z" fill="#eaf1dd" /><path d="M3 63c44-21 82-23 125-6 18 7 34 8 52 3M5 69c43-17 83-18 126-4 17 5 31 5 47 1" stroke="#d3dfbd" strokeWidth="3" /><path d="m123 31 18-14 18 14v19h-36z" fill="#f4f7ed" stroke="#b9c99c" strokeWidth="2" /><path d="M137 50V37h9v13M121 31h40M128 37l10 9m0-9-10 9" stroke="#b9c99c" strokeWidth="2" /></svg>
            </header>
            <div className="seller-order-direct-status">
                <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><rect x="7" y="6" width="19" height="22" rx="3" /><path d="M12 6V4h9v2M12 16l3 3 6-7" /></svg>
                <span>Fulfillment status</span>
                <strong>{formatStatus(selectedOrder.fulfillment.status)}</strong>
            </div>
            {!paymentReady && <p className="seller-orders-error" role="status">Confirm receipt of the buyer’s QR payment before recording pickup or starting delivery.</p>}
            {selectedOrder.seller_location_snapshot?.pickup_instructions && <p className="seller-order-direct-instructions">Pickup instructions: {selectedOrder.seller_location_snapshot.pickup_instructions}</p>}
            {selectedOrder.fulfillment.seller_delivery_started_at && <p>Delivery started: {new Date(selectedOrder.fulfillment.seller_delivery_started_at).toLocaleString()}</p>}
            {selectedOrder.fulfillment.handed_over_at && <p>Handover recorded: {new Date(selectedOrder.fulfillment.handed_over_at).toLocaleString()}{selectedOrder.fulfillment.recipient_name ? ` · Received by ${selectedOrder.fulfillment.recipient_name}` : ''}</p>}
            {selectedOrder.fulfillment.status === 'LEGACY_RECORD_ONLY' && <p>This older order has no recorded direct-fulfillment evidence or buyer receipt confirmation.</p>}
            {selectedOrder.fulfillment.proof_url && <PrivateFileViewer url={selectedOrder.fulfillment.proof_url} fileName={`farmgate-seller-delivery-${selectedOrder.order_reference}`} mimeType={selectedOrder.fulfillment.proof_mime_type} title="Seller delivery evidence" actionLabel="Show proof" showLabelOnMobile />}
            {selectedOrder.fulfillment.proof_captured_at && <p>Photo time provided by seller: {new Date(selectedOrder.fulfillment.proof_captured_at).toLocaleString()}{selectedOrder.fulfillment.proof_recorded_at ? ` · Submitted ${new Date(selectedOrder.fulfillment.proof_recorded_at).toLocaleString()}` : ''}</p>}
            {selectedOrder.fulfillment.delivery_notes && <p>Delivery note: {selectedOrder.fulfillment.delivery_notes}</p>}
            {selectedOrder.fulfillment.seller_can_start_delivery && <div className="seller-order-decision-actions">
                <button className="seller-order-direct-action" type="button" disabled={saving || !paymentReady} onClick={() => void startSellerDelivery()}><svg aria-hidden="true" viewBox="0 0 40 36" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 13 9-5 9 5v10l-9 5-9-5zM15 13l9 5 9-5m-9 5v10" /><path d="M3 29h10l4-4h7c2 0 2 3 0 3h-5m-9 0 3-3" /></svg><span>{saving ? 'Updating...' : 'Start seller delivery'}</span></button>
            </div>}
            {selectedOrder.fulfillment.seller_can_handover_pickup && <>
                {selectedOrder.payment_method === 'COD' && <label className="seller-direct-payment-check"><input type="checkbox" checked={sellerPaymentReceived} onChange={(event) => setSellerPaymentReceived(event.target.checked)} /><span>I received <strong>{amount(selectedOrder.total_amount)}</strong> in cash from the buyer.</span></label>}
                <div className="seller-order-decision-actions"><button className="seller-order-direct-action" type="button" disabled={saving || !paymentReady || selectedOrder.payment_method === 'COD' && !sellerPaymentReceived} onClick={() => void handOverPickup()}><svg aria-hidden="true" viewBox="0 0 40 36" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 11 9-5 9 5v11l-9 5-9-5zM15 11l9 5 9-5m-9 5v11" /><path d="M3 28h10l4-4h7c2 0 2 3 0 3h-5m-9 1 3-3" /><path d="m5 17 4-3 4 2" /></svg><span>{saving ? 'Recording...' : 'Record pickup handover'}</span></button></div>
            </>}
            {selectedOrder.fulfillment.seller_can_submit_delivery_proof && <form className="seller-order-direct-proof" noValidate onSubmit={(event) => void submitSellerDeliveryProof(event)}>
                <h4>Confirm delivery and submit private evidence</h4>
                <label>Photo of the livestock handover<input ref={sellerDeliveryPhotoInputRef} type="file" accept="image/jpeg,image/png,image/webp" disabled={saving || sellerDeliveryPhotoCompressing} onChange={(event) => { void chooseSellerDeliveryPhoto(event.target.files?.[0] ?? null); }} /></label>
                {sellerDeliveryPhotoCompressing && <small role="status">Compressing delivery photo...</small>}
                {sellerDeliveryPhoto && <><ImageUploadPreview file={sellerDeliveryPhoto} alt="Compressed delivery evidence preview" /><small>{sellerDeliveryPhoto.name} · {(sellerDeliveryPhoto.size / 1024 / 1024).toFixed(2)} MB compressed</small></>}
                <label>Person who received the livestock<input type="text" value={sellerDeliveryRecipient} onChange={(event) => setSellerDeliveryRecipient(event.target.value)} minLength={2} maxLength={160} required /></label>
                <label>Delivery note (optional)<textarea value={sellerDeliveryNotes} onChange={(event) => setSellerDeliveryNotes(event.target.value)} maxLength={500} rows={2} /></label>
                <label className="seller-direct-payment-check"><input type="checkbox" checked={livestockHandedOver} onChange={(event) => setLivestockHandedOver(event.target.checked)} /><span>I physically handed the livestock to the buyer or their authorized recipient.</span></label>
                {selectedOrder.payment_method === 'COD' && <label className="seller-direct-payment-check"><input type="checkbox" checked={sellerPaymentReceived} onChange={(event) => setSellerPaymentReceived(event.target.checked)} /><span>I received <strong>{amount(selectedOrder.total_amount)}</strong> in cash from the buyer.</span></label>}
                <small>{IMAGE_UPLOAD_HINT} Photo time comes from the selected file; server submission time is recorded separately. The image is private to the buyer, seller, and administrators.</small>
                <button className="seller-order-direct-action" type="submit" disabled={saving || !paymentReady || sellerDeliveryPhotoCompressing || !sellerDeliveryPhoto || !livestockHandedOver || (selectedOrder.payment_method === 'COD' && !sellerPaymentReceived)}><svg aria-hidden="true" viewBox="0 0 40 36" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 11 9-5 9 5v11l-9 5-9-5zM15 11l9 5 9-5m-9 5v11" /><path d="M3 28h10l4-4h7c2 0 2 3 0 3h-5m-9 1 3-3" /></svg><span>{saving ? 'Submitting evidence...' : 'Confirm delivery and submit evidence'}</span></button>
            </form>}
            {selectedOrder.fulfillment.status === 'AWAITING_BUYER_CONFIRMATION' && <p role="status">Handover is recorded. The order remains open until the buyer reviews and confirms receipt.</p>}
            {selectedOrder.seller_cash_collection && <p>Cash collection {selectedOrder.seller_cash_collection.reference}: {amount(selectedOrder.seller_cash_collection.amount_cents / 100)} recorded by the seller. Farmgate settlement is marked “requires review”; no rider remittance or seller payout was created.</p>}
        </section>
    ) : null;

    return <section className="seller-orders" aria-labelledby="seller-orders-title">
        <header className="seller-orders-heading">
            <div><p className="eyebrow">Order management</p><h2 id="seller-orders-title">Orders</h2><p>Review incoming orders, make a decision, and track delivery. Reading a notification does not confirm an order.</p></div>
            <button
                className={`seller-orders-service-toggle${sellerDeliveryEnabled ? ' is-on' : ''}`}
                type="button"
                aria-label={sellerDeliveryButtonLabel}
                aria-pressed={sellerDeliveryEnabled}
                title={!sellerDeliveryHasLocation && !sellerDeliveryProfileLoading ? 'Save and confirm a pickup location before enabling seller delivery.' : sellerDeliveryButtonLabel}
                disabled={sellerDeliveryProfileLoading || sellerDeliverySaving || !sellerDeliveryHasLocation}
                onClick={() => void toggleSellerDeliveryService()}
            >
                <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9h17v14H3zM20 14h5l4 4v5h-9z" /><circle cx="9" cy="24" r="2.5" /><circle cx="24" cy="24" r="2.5" /><path d="M7 9V6h9" /></svg>
                <span className="seller-orders-service-toggle-label"><span>Seller's Delivery Service</span><strong>{sellerDeliveryProfileLoading ? 'Loading' : sellerDeliverySaving ? 'Saving' : sellerDeliveryEnabled ? 'On' : 'Off'}</strong></span>
            </button>
        </header>
        {sellerDeliveryError && <p className="seller-orders-error seller-orders-service-error" role="alert">{sellerDeliveryError}</p>}
        {!sellerDeliveryProfileLoading && !sellerDeliveryError && !sellerDeliveryHasLocation && <p className="seller-orders-service-help" role="status">Seller delivery is off. Save and confirm a pickup location in your profile to make the service available at checkout.</p>}
        <div className="seller-order-summary" aria-label="Order summary">
            <article className="seller-order-summary-card"><span className="seller-order-summary-icon"><OrderSummaryIcon kind="orders" /></span><span className="seller-order-summary-copy"><small>Total orders</small><strong>{summaryUnavailable ? '—' : orders.length}</strong></span></article>
            <article className="seller-order-summary-card is-pending"><span className="seller-order-summary-icon"><OrderSummaryIcon kind="pending" /></span><span className="seller-order-summary-copy"><small>Pending confirmation</small><strong>{summaryUnavailable ? '—' : pendingCount}</strong></span></article>
            <article className="seller-order-summary-card"><span className="seller-order-summary-icon"><OrderSummaryIcon kind="delivery" /></span><span className="seller-order-summary-copy"><small>Delivered</small><strong>{summaryUnavailable ? '—' : deliveredCount}</strong></span></article>
            <article className="seller-order-summary-card"><span className="seller-order-summary-icon"><OrderSummaryIcon kind="confirmed" /></span><span className="seller-order-summary-copy"><small>Confirmed</small><strong>{summaryUnavailable ? '—' : confirmedCount}</strong></span></article>
        </div>
        <ExpandableFilters
            className="seller-orders-filters"
            toolbarContent={<label className="seller-orders-search">Search orders<input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Order reference, buyer, or livestock" /></label>}
            activeFilterCount={Number(Boolean(search.trim())) + Number(Boolean(statusFilter)) + Number(Boolean(actionFilter)) + Number(dateRange !== 'all')}
            onReset={() => { setSearch(''); setStatusFilter(''); setActionFilter(''); setDateRange('all'); setDateFrom(''); setDateTo(''); setPage(1); }}
        >
            <label>Order action<select value={actionFilter} onChange={(event) => { setActionFilter(event.target.value as typeof actionFilter); setStatusFilter(''); setPage(1); }}>
                <option value="">All actions</option>
                <option value="to-confirm">To confirm</option>
                <option value="to-prepare">To prepare</option>
                <option value="completed">Completed</option>
            </select></label>
            <label>Filter by status<select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="">All statuses</option>{orderStatuses.map((status) => <option key={status} value={status}>{formatStatus(status)}</option>)}</select></label>
            <label>Sort orders<select value={sort} onChange={(event) => { setSort(event.target.value as OrderSort); setPage(1); }}>
                <option value="newest">Date · Newest first</option>
                <option value="oldest">Date · Oldest first</option>
                <option value="highest-total">Total · Highest first</option>
                <option value="lowest-total">Total · Lowest first</option>
                <option value="status">Status · A–Z</option>
                <option value="buyer">Buyer · A–Z</option>
            </select></label>
            <label>Date range<select value={dateRange} onChange={(event) => { setDateRange(event.target.value as OrderDateRange); setPage(1); }}><option value="all">All dates</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="custom">Custom range</option></select></label>
            {dateRange === 'custom' && <div className="seller-orders-custom-dates"><label>From<input type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => { setDateFrom(event.target.value); setPage(1); }} /></label><label>To<input type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => { setDateTo(event.target.value); setPage(1); }} /></label></div>}
        </ExpandableFilters>
        {error && <p className="seller-orders-error" role="alert">{error} {orders.length === 0 && !loading && <button type="button" onClick={() => void refreshOrders()}>Try again</button>}</p>}
        {loading ? <LoadingSkeleton variant="table" count={5} columns={7} label="Loading seller orders" />
            : error && orders.length === 0 ? null
            : orders.length === 0 ? <div className="seller-orders-empty"><h3>No orders yet</h3><p>New buyer orders will appear here when they are placed.</p></div>
                : filteredOrders.length === 0 ? <div className="seller-orders-empty"><h3>No matching orders</h3><p>Try a different search or status filter.</p></div>
                    : <><div className="seller-orders-table-wrap"><table className="seller-orders-table">
                        <thead><tr><th scope="col">Order</th><th scope="col">Date</th><th scope="col">Buyer</th><th scope="col">Livestock</th><th scope="col">Total</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Order actions</span></th></tr></thead>
                        <tbody>{visibleOrders.map((order) => <tr key={order.id}>
                            <td><strong>{order.order_reference}</strong></td>
                            <td><span className="seller-order-cell-icon"><OrderDetailIcon kind="date" /><time dateTime={order.created_at}>{new Date(order.created_at).toLocaleDateString()}</time></span></td>
                            <td><span className="seller-order-cell-icon"><OrderDetailIcon kind="buyer" /><span>{order.shipping_address?.recipient_name ?? order.buyer?.name ?? 'Buyer'}</span></span></td>
                            <td><span className="seller-order-cell-icon"><OrderDetailIcon kind="livestock" /><span>{order.items.map((item) => `${item.quantity} ${item.pricing_type === 'PER_KILO' ? 'kg' : 'head'} ${item.listing?.name ?? 'Removed listing'}`).join(', ')}</span></span></td>
                            <td>{amount(order.total_amount)}</td>
                            <td><span className={`seller-order-status status-${displayOrderStatus(order).toLowerCase().replaceAll(' ', '_')}`}>{displayOrderStatus(order)}</span></td>
                            <td><div className="seller-order-row-actions">
                                <SellerDeliveryAction order={order} onOpen={(orderId) => { void openOrder(orderId, true); }} />
                                <ViewDetailsAction contextLabel={`order ${order.order_reference}`} onClick={() => void openOrder(order.id)} />
                            </div></td>
                        </tr>)}</tbody>
                    </table></div>
                    <div className="seller-order-cards">{visibleOrders.map((order) => <article className="seller-order-card" key={`card-${order.id}`}>
                        <div className="seller-order-card-heading"><strong>{order.order_reference}</strong><span className={`seller-order-status status-${displayOrderStatus(order).toLowerCase().replaceAll(' ', '_')}`}>{displayOrderStatus(order)}</span></div>
                        <dl>
                            <div><dt><OrderDetailIcon kind="date" />Date</dt><dd><time dateTime={order.created_at}>{new Date(order.created_at).toLocaleDateString()}</time></dd></div>
                            <div><dt><OrderDetailIcon kind="buyer" />Buyer</dt><dd>{order.shipping_address?.recipient_name ?? order.buyer?.name ?? 'Buyer'}</dd></div>
                            <div><dt><OrderDetailIcon kind="livestock" />Livestock</dt><dd>{order.items.map((item) => `${item.quantity} ${item.pricing_type === 'PER_KILO' ? 'kg' : 'head'} ${item.listing?.name ?? 'Removed listing'}`).join(', ')}</dd></div>
                            <div><dt>Total</dt><dd>{amount(order.total_amount)}</dd></div>
                        </dl>
                        <div className="seller-order-card-actions">
                            <SellerDeliveryAction order={order} onOpen={(orderId) => { void openOrder(orderId, true); }} />
                            <ViewDetailsAction contextLabel={`order ${order.order_reference}`} onClick={() => void openOrder(order.id)} />
                        </div>
                    </article>)}</div>
                    <div className="seller-orders-pagination">
                        <span>Showing {(page - 1) * ordersPerPage + 1}–{Math.min(page * ordersPerPage, sortedOrders.length)} of {sortedOrders.length} orders</span>
                        {lastPage > 1 && <Pagination page={page} lastPage={lastPage} onChange={setPage} />}
                    </div></>}
        {selectedOrder && !sellerDeliveryModalOnly && <FarmgateDetailDialog
            eyebrow="Order details"
            title={selectedOrder.order_reference}
            description={<time dateTime={selectedOrder.created_at}>{new Date(selectedOrder.created_at).toLocaleString()}</time>}
            onClose={closeOrderModal}
            closeDisabled={saving}
            className="seller-order-modal"
            contentClassName="seller-order-content"
        >
                {detailsLoading ? <p role="status">Loading order details...</p> : detailsError ? <p className="seller-orders-error" role="alert">{detailsError} <button type="button" onClick={() => void openOrder(selectedOrder.id)}>Try again</button></p> : <>
                    <div className="seller-order-detail-grid">
                        <section><h3>Buyer</h3><p>{selectedOrder.buyer?.name ?? selectedOrder.shipping_address?.recipient_name ?? 'Buyer'}</p>{selectedOrder.shipping_address?.phone_number && <p>Phone: {selectedOrder.shipping_address.phone_number}</p>}</section>
                        <section><h3>{selectedOrder.delivery_method === 'SELF_PICKUP' ? 'Pickup' : 'Delivery'}</h3><p>{selectedOrder.delivery_method?.replaceAll('_', ' ') ?? 'Not specified'}</p><p>{orderAddress(selectedOrder)}</p>{selectedOrder.shipping_address?.delivery_notes && <p>Notes: {selectedOrder.shipping_address.delivery_notes}</p>}</section>
                        <section><h3>Payment</h3><p>{selectedOrder.payment_method?.replaceAll('_', ' ') ?? 'Not specified'} · {selectedOrder.payment_status?.replaceAll('_', ' ') ?? 'Status unavailable'}</p><p>Payment reference: {selectedOrder.payment_reference ?? 'Not available'}</p></section>
                        <section><h3>Order status</h3><p><span className={`seller-order-status status-${displayOrderStatus(selectedOrder).toLowerCase().replaceAll(' ', '_')}`}>{displayOrderStatus(selectedOrder)}</span></p></section>
                    </div>
                    {['GCASH', 'QRPH'].includes(selectedOrder.payment_method ?? '') && <section className="seller-order-payment-review" aria-labelledby="seller-order-payment-review-title">
                        <header><h3 id="seller-order-payment-review-title">QR payment review</h3><span>{selectedOrder.payment_status?.replaceAll('_', ' ') ?? 'Status unavailable'}</span></header>
                        {selectedOrder.payment_proof ? <>
                            <p>Submitted {new Date(selectedOrder.payment_proof.submitted_at).toLocaleString()}. Confirm the transfer in your wallet; a screenshot alone does not confirm receipt.</p>
                            <PrivateFileViewer
                                url={selectedOrder.payment_proof.image_url}
                                fileName={`farmgate-payment-proof-${selectedOrder.order_reference}`}
                                title={`Buyer payment proof for ${selectedOrder.order_reference}`}
                                actionLabel="View buyer proof"
                                showLabelOnMobile
                            />
                            {selectedOrder.payment_proof.rejection_reason && <p className="seller-order-payment-rejection">Previous rejection note: {selectedOrder.payment_proof.rejection_reason}</p>}
                            {selectedOrder.payment_proof.status === 'PENDING' && selectedOrder.payment_status === 'PENDING' && <div className="seller-order-payment-actions">
                                <button type="button" disabled={saving} onClick={() => void reviewPaymentProof('approve')}>{saving ? 'Saving...' : 'Confirm funds received'}</button>
                                <button type="button" className="danger" disabled={saving} onClick={() => void reviewPaymentProof('reject')}>Reject proof</button>
                            </div>}
                            {selectedOrder.payment_proof.status === 'PENDING' && <p role="status">Order progress is blocked until you verify receipt or reject the proof.</p>}
                        </> : <p>No buyer payment proof has been submitted. Do not mark the order paid based on a transfer promise or an old payment provider status.</p>}
                    </section>}
                    <section className="seller-order-items"><h3>Livestock and amounts</h3><div className="seller-order-table-scroll"><table><thead><tr><th scope="col">Livestock listing</th><th scope="col">Quantity</th><th scope="col">Unit price</th><th scope="col">Amount</th></tr></thead><tbody>{selectedOrder.items.map((item) => <tr key={item.id}><td>{item.listing?.name ?? 'Removed listing'}</td><td>{item.quantity} {item.pricing_type === 'PER_KILO' ? 'kg' : 'head'}</td><td>{amount(item.unit_price)}</td><td>{amount(item.total_amount)}</td></tr>)}</tbody></table></div><p>Livestock: {amount(selectedOrder.subtotal_amount)} · Delivery: {amount(selectedOrder.delivery_fee)}{selectedOrder.delivery_distance_km !== null && selectedOrder.delivery_distance_km !== undefined ? ` · ${Number(selectedOrder.delivery_distance_km).toFixed(2)} km (${selectedOrder.delivery_distance_method === 'OSRM_BARANGAY_ESTIMATE' ? 'barangay-level road distance estimate' : 'OSRM road route'})` : ''}{Number(selectedOrder.platform_fee ?? 0) > 0 ? ` · Platform fee: ${amount(selectedOrder.platform_fee)}` : ''}{Number(selectedOrder.order_processing_fee ?? 0) > 0 ? ` · Order processing: ${amount(selectedOrder.order_processing_fee)}` : ''}{Number(selectedOrder.transaction_fee ?? 0) > 0 ? ` · Transaction fee: ${amount(selectedOrder.transaction_fee)}` : ''}{Number(selectedOrder.payment_processing_fee ?? 0) > 0 ? ` · Payment processing: ${amount(selectedOrder.payment_processing_fee)}` : ''}{Number(selectedOrder.buyer_service_fee ?? 0) > 0 ? ` · Buyer service: ${amount(selectedOrder.buyer_service_fee)}` : ''}{Number(selectedOrder.discount_amount ?? 0) > 0 ? ` · Discount: − ${amount(selectedOrder.discount_amount)}` : ''} · Total: <strong>{amount(selectedOrder.total_amount)}</strong></p></section>
                    {selectedOrder.delivery_method !== 'SELLER_DELIVERY' && directFulfillmentSection}
                    <section className="seller-order-delivery"><h3>Rider assignment</h3>
                        {delivery?.delivery_reference && <p>Delivery reference: <strong>{delivery.delivery_reference}</strong></p>}
                        {selectedOrder.delivery_method !== 'STANDARD_DELIVERY' ? <p>No rider assignment is required for this delivery method.</p>
                            : ['CANCELLED', 'REJECTED', 'COMPLETED'].includes(selectedOrder.status) ? <p>No active rider assignment is required for this {formatStatus(selectedOrder.status).toLowerCase()} order.</p>
                            : riderConfirmed ? <p role="status">Assigned to {delivery?.rider?.name ?? 'rider'} · {formatStatus(delivery?.status ?? '')}{delivery?.assigned_at ? ` · ${new Date(delivery.assigned_at).toLocaleString()}` : ''}</p>
                                : delivery?.status === 'RIDER_OFFERED' || delivery?.status === 'SEARCHING_FOR_RIDER' ? <p role="status">{delivery.status === 'RIDER_OFFERED' ? `Offer sent to ${delivery.rider?.name ?? 'a rider'}; awaiting acceptance.` : 'Offers have been sent to available riders; awaiting acceptance.'}</p>
                                    : selectedOrder.status !== 'READY_FOR_PICKUP' && selectedOrder.status !== 'FULFILLING'
                                        ? <p role="status">Rider assignment begins when the order is ready for pickup{delivery?.status ? ` · ${formatStatus(delivery.status)}` : ''}.</p>
                                        : <><p role="status">No verified, available rider with a recent location is within the configured assignment distance yet{delivery?.status ? ` · ${formatStatus(delivery.status)}` : ''}. Nearby riders should refresh their location while available.</p><button type="button" className="seller-order-retry" onClick={() => void retryRiderAssignment()} disabled={saving}>{saving ? 'Retrying...' : 'Retry rider assignment'}</button></>}
                    </section>
                    <section ref={sellerReceiptRef} className="seller-order-receipt buyer-order-receipt seller-order-receipt-print" aria-labelledby="seller-order-receipt-title">
                        <header className="seller-receipt-brand">
                            <span className="seller-receipt-brand-mark">FARM<span>GATE</span></span>
                            <p className="eyebrow">Order receipt</p>
                            <h3 id="seller-order-receipt-title">{shopName}</h3>
                            <p>{selectedOrder.seller?.name ?? 'Farmgate Seller'}{shopPhone ? ` · ${shopPhone}` : ''}</p>
                            {shopAddress && <p>{shopAddress}</p>}
                            <p className="seller-receipt-document-label">Farmgate order receipt · Not a BIR-registered invoice or official receipt</p>
                        </header>
                        <p className="buyer-order-receipt-meta"><strong>Order reference: {selectedOrder.order_reference}</strong><br />Order placed <time dateTime={selectedOrder.created_at}>{new Date(selectedOrder.created_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })} (Asia/Manila)</time>{delivery?.delivery_reference && <><br /><span className="receipt-print-exclude">Delivery reference: {delivery.delivery_reference}</span></>}</p>
                        <div className="buyer-order-receipt-parties">
                            <div><strong>Buyer</strong><span>{selectedOrder.shipping_address?.recipient_name ?? selectedOrder.buyer?.name ?? 'Buyer'}</span>{selectedOrder.shipping_address?.phone_number && <span>{selectedOrder.shipping_address.phone_number}</span>}</div>
                            <div><strong>{selectedOrder.delivery_method === 'SELF_PICKUP' ? 'Pickup' : 'Delivery'}</strong><span>{orderAddress(selectedOrder)}</span></div>
                        </div>
                        <dl className="buyer-order-receipt-payment">
                            <div><dt>Payment method</dt><dd>{selectedOrder.payment_method?.replaceAll('_', ' ') ?? 'Not specified'}</dd></div>
                            <div><dt>Payment status</dt><dd>{selectedOrder.payment_status?.replaceAll('_', ' ') ?? 'Status unavailable'}</dd></div>
                            {selectedOrder.payment_reference && <div><dt>Payment reference</dt><dd>{selectedOrder.payment_reference}</dd></div>}
                            <div><dt>Order status</dt><dd>{displayOrderStatus(selectedOrder)}</dd></div>
                        </dl>
                        <table className="buyer-order-receipt-items">
                            <thead><tr><th scope="col">Livestock</th><th scope="col">Quantity</th><th scope="col">Unit price</th><th scope="col">Line total</th></tr></thead>
                            <tbody>{selectedOrder.items.map((item) => <tr key={item.id}>
                                <td>{item.listing?.name ?? 'Removed listing'}</td>
                                <td>{item.quantity.toLocaleString('en-PH')} {item.pricing_type === 'PER_KILO' ? 'kg' : 'head'}</td>
                                <td>{amount(item.unit_price)} / {item.pricing_type === 'PER_KILO' ? 'kg' : 'head'}</td>
                                <td>{amount(item.total_amount)}</td>
                            </tr>)}</tbody>
                        </table>
                        <dl className="buyer-order-receipt-totals">
                            <div><dt>Livestock total</dt><dd>{amount(selectedOrder.subtotal_amount)}</dd></div>
                            <div><dt>{selectedOrder.delivery_method === 'SELF_PICKUP' ? 'Pickup fee' : 'Delivery fee'}</dt><dd>{amount(selectedOrder.delivery_fee)}</dd></div>
                            {Number(selectedOrder.platform_fee ?? 0) > 0 && <div><dt>Platform fee</dt><dd>{amount(selectedOrder.platform_fee)}</dd></div>}
                            {Number(selectedOrder.order_processing_fee ?? 0) > 0 && <div><dt>Order processing fee</dt><dd>{amount(selectedOrder.order_processing_fee)}</dd></div>}
                            {Number(selectedOrder.transaction_fee ?? 0) > 0 && <div><dt>Transaction fee</dt><dd>{amount(selectedOrder.transaction_fee)}</dd></div>}
                            {Number(selectedOrder.payment_processing_fee ?? 0) > 0 && <div><dt>Payment processing fee</dt><dd>{amount(selectedOrder.payment_processing_fee)}</dd></div>}
                            {Number(selectedOrder.buyer_service_fee ?? 0) > 0 && <div><dt>Buyer service fee</dt><dd>{amount(selectedOrder.buyer_service_fee)}</dd></div>}
                            {Number(selectedOrder.discount_amount ?? 0) > 0 && <div><dt>Discount</dt><dd>− {amount(selectedOrder.discount_amount)}</dd></div>}
                            <div className="buyer-order-grand-total"><dt>Total</dt><dd>{amount(selectedOrder.total_amount)}</dd></div>
                        </dl>
                        {canIssuePickupCode && <div className="seller-receipt-pickup">
                            <h4>Order verification QR · Assigned rider only</h4>
                            {pickupCodeIsCurrent && pickupCode
                                ? <div className="buyer-order-receipt-verification">
                                    <QRCodeSVG value={pickupCode.code} size={152} level="M" marginSize={2} aria-label="Order pickup verification QR code for the assigned rider" />
                                    <p>Persistent order QR · for pickup and drop-off verification</p>
                                    <small>Show this code only to the currently assigned rider. It remains valid until delivery is verified or the order is cancelled.</small>
                                </div>
                                : <p>An order pickup QR will be included when you print this receipt. You can also create one now.</p>}
                            <button type="button" className="seller-inline-action seller-receipt-screen-action" disabled={pickupCodeLoading} onClick={() => void issuePickupCode()}>{pickupCodeLoading ? 'Preparing secure QR…' : pickupCodeIsCurrent ? 'Refresh order QR' : 'Show order QR in receipt'}</button>
                        </div>}
                        <footer className="seller-receipt-footer">Generated by Farmgate · {new Date().toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })} (Asia/Manila)</footer>
                        {pickupCodeError && <p className="seller-orders-error seller-receipt-screen-action" role="alert">{pickupCodeError}</p>}
                        <div className="buyer-order-receipt-actions seller-receipt-screen-action">
                            <button className="buyer-order-receipt-done" type="button" onClick={() => {
                                const receipt = sellerReceiptRef.current;
                                if (receipt) downloadReceipt(receipt, `Farmgate_Order_${selectedOrder.order_reference}.html`);
                            }}>Download receipt (HTML)</button>
                            <button className="buyer-order-receipt-done" type="button" disabled={pickupCodeLoading} onClick={() => void printReceipt()}>{pickupCodeLoading ? 'Preparing receipt…' : 'Print / save as PDF'}</button>
                        </div>
                    </section>
                    {delivery && <DeliveryTrackingPanel
                        deliveryId={delivery.id}
                        sellerName={selectedOrder.seller?.name ?? 'Seller'}
                        buyerName={selectedOrder.shipping_address?.recipient_name ?? selectedOrder.buyer?.name ?? 'Buyer'}
                        sellerLatitude={selectedOrder.seller_location_snapshot?.latitude ?? delivery.pickup_latitude ?? selectedOrder.seller?.seller_profile?.latitude ?? null}
                        sellerLongitude={selectedOrder.seller_location_snapshot?.longitude ?? delivery.pickup_longitude ?? selectedOrder.seller?.seller_profile?.longitude ?? null}
                        buyerLatitude={selectedOrder.shipping_address?.latitude ?? null}
                        buyerLongitude={selectedOrder.shipping_address?.longitude ?? null}
                        sellerAddress={shopAddress}
                        buyerAddress={orderAddress(selectedOrder)}
                        deliveryMethod={selectedOrder.delivery_method}
                        onStatusChange={(status) => setSelectedOrder((current) => {
                            if (!current?.delivery || current.delivery.status === status) return current;
                            return { ...current, delivery: { ...current.delivery, status } };
                        })}
                    />}
                    {canDecide && <section className="seller-order-decision" aria-label="Order decision">
                        {!paymentReady && <p className="seller-orders-error">This online payment is awaiting confirmation. You can decide after payment is confirmed.</p>}
                        {selectedOrder.payment_method !== 'COD' && selectedOrder.payment_status !== 'PAID' ? null : <div className="seller-order-decision-actions">
                            <button type="button" disabled={saving || confirming} onClick={() => void decideOrder('CONFIRMED')}>{confirming ? 'Confirming...' : saving ? 'Updating...' : 'Accept order'}</button>
                            <label>Reason for rejection<textarea value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} maxLength={500} required rows={2} /></label>
                            <button type="button" className="danger" disabled={saving || confirming || !rejectReason.trim()} onClick={() => void decideOrder('REJECTED')}>{confirming ? 'Confirming...' : saving ? 'Updating...' : 'Reject order'}</button>
                        </div>}
                    </section>}
                    {selectedOrder.status === 'CONFIRMED' && <section className="seller-order-decision" aria-label="Order preparation">
                        <h3>Order preparation</h3>
                        <p>Begin preparing the accepted order. Mark it ready when it can be handed over for pickup.</p>
                        {!paymentReady && <p className="seller-orders-error">This online payment is awaiting confirmation. You can continue after payment is confirmed.</p>}
                        <div className="seller-order-decision-actions">
                            <button type="button" disabled={saving || confirming || !paymentReady} onClick={() => void decideOrder('PREPARING')}>{confirming ? 'Confirming...' : saving ? 'Updating...' : 'Start preparing'}</button>
                        </div>
                    </section>}
                    {selectedOrder.status === 'PREPARING' && <section className="seller-order-decision" aria-label="Pickup readiness">
                        <h3>Pickup readiness</h3>
                        <p>Mark the order ready only after it has been prepared. For standard delivery, this starts rider assignment.</p>
                        {!paymentReady && <p className="seller-orders-error">This online payment is awaiting confirmation. You can continue after payment is confirmed.</p>}
                        <div className="seller-order-decision-actions">
                            <button type="button" disabled={saving || confirming || !paymentReady} onClick={() => void decideOrder('READY_FOR_PICKUP')}>{confirming ? 'Confirming...' : saving ? 'Updating...' : 'Mark Ready for Pickup'}</button>
                        </div>
                    </section>}
                    <section className="seller-order-history"><h3>Order history</h3>{selectedOrder.status_history?.length ? <ol>{selectedOrder.status_history.map((entry) => <li key={entry.id}><strong>{formatStatus(entry.to_status)}</strong><span>{entry.actor?.name ? ` · ${entry.actor.name}` : ''} · {new Date(entry.created_at).toLocaleString()}</span>{entry.reason && <p>{entry.reason}</p>}</li>)}</ol> : <p>No status history is recorded.</p>}</section>
                    {!!selectedOrder.activities?.length && <section className="seller-order-history"><h3>Case and review activity</h3><ol>{selectedOrder.activities.map((activity) => <li key={activity.id}><strong>{activity.activity_key.replaceAll('_', ' ')}</strong><span>{activity.actor?.name ? ` · ${activity.actor.name}` : ''} · {new Date(activity.created_at).toLocaleString()}</span><p>{activity.details}</p></li>)}</ol></section>}
                </>}
        </FarmgateDetailDialog>}
        {selectedOrder && sellerDeliveryModalOnly && <FarmgateDetailDialog
            eyebrow="Seller delivery"
            title={selectedOrder.order_reference}
            description={<time dateTime={selectedOrder.created_at}>{new Date(selectedOrder.created_at).toLocaleString()}</time>}
            onClose={closeOrderModal}
            closeDisabled={saving}
            className="seller-delivery-modal"
            contentClassName="seller-delivery-modal-content"
        >
            {detailsLoading ? <p role="status">Loading delivery details...</p>
                : detailsError ? <p className="seller-orders-error" role="alert">{detailsError} <button type="button" onClick={() => void openOrder(selectedOrder.id, true)}>Try again</button></p>
                    : directFulfillmentSection ?? <p role="status">Seller delivery details are unavailable for this order.</p>}
        </FarmgateDetailDialog>}
    </section>;
}
