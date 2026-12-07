import React from 'react';
import { Button, ViewDetailsAction } from '../../shared/components/Button';
import api, { initializeCsrf } from '../../lib/api';
import type { User } from '../../shared/types';
import { confirmAction, showError, showSuccess } from '../../lib/alerts';
import { BuyerAddresses } from './BuyerAddresses';
import { LoadingSkeleton } from '../../shared/components/LoadingSkeleton';
import { Pagination } from '../../shared/components/Pagination';
import { ExpandableFilters } from '../../shared/components/ExpandableFilters';
import { NotificationDeviceSettings } from './NotificationDeviceSettings';
import { FarmgateHelpLegal } from '../shared/FarmgateLegalInformation';
import { AccountSwitcher, type SwitchableRole } from '../shared/AccountSwitcher';
import { ImageUploadPreview, IMAGE_UPLOAD_HINT, imageUploadError } from '../../shared/components/ImageUploadPreview';
import { FileDropzone } from '../../shared/components/FileDropzone';
import { compressProfileImage } from '../../shared/imageCompression';
import { PrivateMediaList } from '../shared/PrivateMediaList';
import { ValidatedField } from '../../shared/components/ValidatedField';
import { useFormValidation } from '../../shared/hooks/useFormValidation';
import { maximumLength, minimumLength, normalizePhilippineMobileNumber, philippineMobileNumber, required } from '../../shared/validation';
import { FeatureGuidesSettings, FeatureIntroductionButton } from '../../shared/components/FeatureIntroduction';

type ProfileSection = 'profile' | 'addresses' | 'password' | 'settings' | 'orders' | 'reviews';

type BuyerOrder = {
    id: number;
    order_reference: string;
    status: string;
    buyer_can_cancel?: boolean;
    buyer_cancellation_blocked_reason?: string;
    total_amount: string;
    payment_method?: string | null;
    cod_payment?: {
        amount_due: string;
        status: string;
        collection_status: string | null;
        remittance_status: string | null;
    } | null;
    subtotal_amount?: string;
    delivery_fee?: string;
    delivery_method?: string;
    created_at: string;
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
    seller?: {
        name: string;
        seller_profile?: {
            latitude: number | string | null;
            longitude: number | string | null;
            address?: string | null;
        } | null;
    } | null;
    delivery?: {
        status: string;
        pickup_latitude?: number | null;
        pickup_longitude?: number | null;
    } | null;
    items: { id: number; quantity: number; listing?: { id?: number; name: string } | null }[];
};

type OrderFilter = string;
type AccountPreference = 'order_notifications' | 'chat_notifications' | 'event_notifications' | 'shop_announcement_notifications' | 'allow_direct_messages';

const baseOrderFilters: { id: OrderFilter; label: string }[] = [
    { id: 'ALL', label: 'All' },
    { id: 'PENDING', label: 'Pending' },
    { id: 'CONFIRMED', label: 'Confirmed' },
    { id: 'PREPARING', label: 'Preparing' },
    { id: 'READY_FOR_PICKUP', label: 'Ready for Pickup' },
    { id: 'ON_THE_WAY', label: 'On the Way' },
    { id: 'DELIVERED', label: 'Delivered' },
    { id: 'COMPLETE', label: 'Complete' },
    { id: 'CANCELLED', label: 'Cancelled' },
    { id: 'REJECTED', label: 'Rejected' },
    { id: 'REVIEWS', label: 'Reviews' },
];
const knownOrderStatuses = new Set([
    'PENDING_CONFIRMATION',
    'CONFIRMED',
    'PREPARING',
    'READY_FOR_PICKUP',
    'FULFILLING',
    'COMPLETED',
    'CANCELLED',
    'REJECTED',
]);
const buyerOrdersPageSize = 5;

function codPaymentStatusLabel(status: string): string {
    if (status === 'AWAITING_CONFIRMATION') return 'Awaiting Farmgate confirmation';
    if (status === 'PAID') return 'Paid';

    return 'Not paid';
}

type BuyerReview = {
    id: number;
    review_reference: string;
    order_id: number;
    order?: { order_reference: string } | null;
    seller?: { name: string } | null;
    listing?: { name: string } | null;
    media?: { id: number; mime_type: string; original_name: string; url: string }[];
    rating: number;
    comment: string | null;
    status: string;
    created_at: string;
};

function BuyerReviewCard({ review }: { review: BuyerReview }) {
    return <article className="buyer-profile-record" key={review.id}>
        <div><strong>{review.review_reference} · {review.listing?.name ?? `Order ${review.order?.order_reference ?? 'reference unavailable'}`}</strong><span className="buyer-review-stars" aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span></div>
        <p>{review.comment || 'No written comment.'}</p>
        <PrivateMediaList files={review.media} />
        <footer><span>Seller: {review.seller?.name ?? 'Seller'} · {review.status.replaceAll('_', ' ')}</span><time dateTime={review.created_at}>{memberSince(review.created_at)}</time></footer>
    </article>;
}

const profileSections: { id: ProfileSection; label: string; icon: 'profile' | 'address' | 'password' | 'settings' | 'orders' | 'reviews' }[] = [
    { id: 'profile', label: 'Profile', icon: 'profile' },
    { id: 'addresses', label: 'Addresses', icon: 'address' },
    { id: 'password', label: 'Change Password', icon: 'password' },
    { id: 'settings', label: 'Account Settings', icon: 'settings' },
    { id: 'orders', label: 'My Orders', icon: 'orders' },
    { id: 'reviews', label: 'My Reviews', icon: 'reviews' },
];

function ProfileMenuIcon({ name }: { name: (typeof profileSections)[number]['icon'] }) {
    const paths: Record<typeof name, React.ReactNode> = {
        profile: <><circle cx="12" cy="8" r="3.5" /><path d="M5 21a7 7 0 0 1 14 0" /></>,
        address: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
        password: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" /></>,
        settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.2 1-.9 1.7-1.5-.5a8 8 0 0 1-1.7 1l-.3 1.6h-2l-.4-1.5a8 8 0 0 1-1.9 0l-.7 1.4-1.8-.8.3-1.6a8 8 0 0 1-1.4-1.4l-1.6.3-.7-1.8 1.4-.8a8 8 0 0 1 0-1.9l-1.4-.7.8-1.8 1.6.3a8 8 0 0 1 1.4-1.4l-.3-1.6 1.8-.7.8 1.4a8 8 0 0 1 1.9 0l.7-1.4 1.8.8-.3 1.6a8 8 0 0 1 1.4 1.4l1.6-.3.7 1.8-1.4.8a8 8 0 0 1 0 1.9Z" /></>,
        orders: <><path d="M5 4h14v17H5zM8 8h8M8 12h8M8 16h5" /></>,
        reviews: <><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z" /></>,
    };

    return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function ProfileFieldIcon({ name }: { name: 'user' | 'email' | 'phone' | 'password' | 'calendar' }) {
    const paths: Record<typeof name, React.ReactNode> = {
        user: <><circle cx="12" cy="8" r="3.5" /><path d="M5 21a7 7 0 0 1 14 0" /></>,
        email: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
        phone: <path d="M7 3H5a2 2 0 0 0-2 2c0 8.8 7.2 16 16 16a2 2 0 0 0 2-2v-2l-4-2-2 2a13 13 0 0 1-6-6l2-2-2-4Z" />,
        password: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" /></>,
        calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    };

    return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function ProfileAvatar({ user, large = false, summary = false }: { user: User; large?: boolean; summary?: boolean }) {
    const [imageFailed, setImageFailed] = React.useState(false);

    React.useEffect(() => {
        setImageFailed(false);
    }, [user.profile_photo_url]);

    return <div className={`buyer-profile-avatar${large ? ' large' : ''}${summary ? ' summary' : ''}`}>
        {user.profile_photo_url && !imageFailed ? <img src={user.profile_photo_url} alt={`${user.name}'s profile`} onError={() => setImageFailed(true)} /> : <svg aria-label="Default profile image" role="img" viewBox="0 0 100 100"><circle cx="50" cy="50" r="49" /><path d="M50 52c12 0 20-10 20-23S62 8 50 8 30 17 30 29s8 23 20 23Zm0 8c-20 0-35 11-35 25v7h70v-7c0-14-15-25-35-25Z" /></svg>}
    </div>;
}

function memberSince(value?: string | null): string {
    if (!value) return 'Not available';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? 'Not available'
        : date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

function displayOrderStatus(order: BuyerOrder): string {
    const labels: Record<string, string> = {
        PENDING_CONFIRMATION: 'Pending confirmation',
        CONFIRMED: 'Confirmed',
        PREPARING: 'Preparing',
        READY_FOR_PICKUP: 'Ready for pickup',
        FULFILLING: 'On the way',
        COMPLETED: 'Complete',
        CANCELLED: 'Cancelled',
        REJECTED: 'Rejected',
    };
    return labels[order.status] ?? `Other status (${order.status.replaceAll('_', ' ')})`;
}

function hasDeliveryAwaitingOrderCompletion(order: BuyerOrder): boolean {
    return order.delivery?.status === 'DELIVERED'
        && !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(order.status);
}

function orderMatchesFilter(order: BuyerOrder, filter: OrderFilter): boolean {
    switch (filter) {
        case 'ALL': return true;
        case 'PENDING': return order.status === 'PENDING_CONFIRMATION';
        case 'CONFIRMED': return order.status === 'CONFIRMED';
        case 'PREPARING': return order.status === 'PREPARING';
        case 'READY_FOR_PICKUP': return order.status === 'READY_FOR_PICKUP';
        case 'ON_THE_WAY': return order.status === 'FULFILLING';
        case 'DELIVERED': return hasDeliveryAwaitingOrderCompletion(order);
        case 'COMPLETE': return order.status === 'COMPLETED';
        case 'CANCELLED': return order.status === 'CANCELLED';
        case 'REJECTED': return order.status === 'REJECTED';
        case 'REVIEWS': return false;
        default: return filter.startsWith('STATUS:') && order.status === filter.slice('STATUS:'.length);
    }
}

export function BuyerProfile({ user, onUserUpdated, onLogout, onSwitchAccount, onNavigateHome, onOpenOrder, initialSection = 'profile' }: { user: User; onUserUpdated: (user: User) => void; onLogout: () => void; onSwitchAccount: (role: SwitchableRole) => Promise<void>; onNavigateHome: () => void; onOpenOrder: (orderId: number) => void; initialSection?: 'profile' | 'addresses' | 'settings' | 'notification-settings' | 'orders' }) {
    const [section, setSection] = React.useState<ProfileSection>(initialSection === 'notification-settings' ? 'settings' : initialSection);
    const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
    const mobileMenuButtonRef = React.useRef<HTMLButtonElement | null>(null);
    const profileSidebarRef = React.useRef<HTMLElement | null>(null);
    const editProfileDialogRef = React.useRef<HTMLDivElement | null>(null);
    const editProfileNameRef = React.useRef<HTMLInputElement | null>(null);
    const editProfileButtonRef = React.useRef<HTMLButtonElement | null>(null);
    const photoUploadInProgressRef = React.useRef(false);
    const notificationSettingsHeadingRef = React.useRef<HTMLHeadingElement | null>(null);
    const notificationSettingsFocusHandled = React.useRef(false);
    const [editing, setEditing] = React.useState(false);
    const [name, setName] = React.useState(user.name);
    const [username, setUsername] = React.useState(user.username ?? user.email.split('@')[0]);
    const [phoneNumber, setPhoneNumber] = React.useState(user.phone_number ?? '');
    const [phoneCode, setPhoneCode] = React.useState('');
    const [phoneVerificationBusy, setPhoneVerificationBusy] = React.useState(false);
    const [currentPassword, setCurrentPassword] = React.useState('');
    const [newPassword, setNewPassword] = React.useState('');
    const [passwordConfirmation, setPasswordConfirmation] = React.useState('');
    const [orders, setOrders] = React.useState<BuyerOrder[]>([]);
    const [reviews, setReviews] = React.useState<BuyerReview[]>([]);
    const [orderFilter, setOrderFilter] = React.useState<OrderFilter>('ALL');
    const [orderSearch, setOrderSearch] = React.useState('');
    const [orderPage, setOrderPage] = React.useState(1);
    const [reviewPage, setReviewPage] = React.useState(1);
    const [orderRevision, setOrderRevision] = React.useState(0);
    const [orderLoadError, setOrderLoadError] = React.useState('');
    const [cancellingOrderId, setCancellingOrderId] = React.useState<number | null>(null);
    const [dataLoading, setDataLoading] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [accountSettingsLoading, setAccountSettingsLoading] = React.useState(false);
    const [savingPreference, setSavingPreference] = React.useState<AccountPreference | null>(null);
    const [verificationSending, setVerificationSending] = React.useState(false);
    const [emailVerifiedAt, setEmailVerifiedAt] = React.useState<string | null>(user.email_verified_at ?? null);
    const [accountPreferences, setAccountPreferences] = React.useState<Record<AccountPreference, boolean>>({
        order_notifications: true,
        chat_notifications: true,
        event_notifications: true,
        shop_announcement_notifications: false,
        allow_direct_messages: true,
    });
    const [photoCandidate, setPhotoCandidate] = React.useState<File | null>(null);
    const [message, setMessage] = React.useState('');
    const [error, setError] = React.useState('');
    const [referralCode, setReferralCode] = React.useState('');
    const [referralClaimBusy, setReferralClaimBusy] = React.useState(false);
    const [referralMessage, setReferralMessage] = React.useState('');
    const profileValidation = useFormValidation(
        { name, username },
        {
            rules: {
                name: (value) => required(value, 'Full name') ?? maximumLength(value, 120, 'Full name'),
                username: (value) => required(value, 'Username')
                    ?? minimumLength(value, 3, 'Username')
                    ?? maximumLength(value, 32, 'Username')
                    ?? (/^[\p{L}\p{M}\p{N}_-]+$/u.test(value) ? null : 'Use only letters, numbers, hyphens, and underscores.'),
            },
        },
    );
    const phoneValidation = useFormValidation(
        { phoneNumber },
        {
            rules: { phoneNumber: (value) => philippineMobileNumber(value) },
            fieldNameMap: { phone_number: 'phoneNumber' },
        },
    );

    React.useEffect(() => {
        setName(user.name);
        setUsername(user.username ?? user.email.split('@')[0]);
        setPhoneNumber(user.phone_number ?? '');
    }, [user]);

    React.useEffect(() => {
        setSection(initialSection === 'notification-settings' ? 'settings' : initialSection);
    }, [initialSection]);

    React.useEffect(() => {
        if (!mobileMenuOpen) return undefined;
        const sidebar = profileSidebarRef.current;
        const firstItem = sidebar?.querySelector<HTMLButtonElement>('.buyer-profile-nav-group > button:not(:disabled)');
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        firstItem?.focus();

        function handleMenuKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                event.preventDefault();
                setMobileMenuOpen(false);
                mobileMenuButtonRef.current?.focus();
                return;
            }
            if (event.key !== 'Tab' || !sidebar) return;
            const focusable = Array.from(sidebar.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])')).filter((item) => item.getClientRects().length > 0);
            if (!focusable.length) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        window.addEventListener('keydown', handleMenuKeyDown);
        return () => {
            window.removeEventListener('keydown', handleMenuKeyDown);
            document.body.style.overflow = previousOverflow;
        };
    }, [mobileMenuOpen]);

    React.useEffect(() => {
        if (!editing) return undefined;
        const dialog = editProfileDialogRef.current;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        editProfileNameRef.current?.focus();

        function handleDialogKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                event.preventDefault();
                setEditing(false);
                editProfileButtonRef.current?.focus();
                return;
            }
            if (event.key !== 'Tab' || !dialog) return;
            const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])'));
            if (!focusable.length) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        window.addEventListener('keydown', handleDialogKeyDown);
        return () => {
            window.removeEventListener('keydown', handleDialogKeyDown);
            document.body.style.overflow = previousOverflow;
        };
    }, [editing]);

    React.useEffect(() => {
        if (section !== 'settings' || initialSection !== 'notification-settings' || notificationSettingsFocusHandled.current) return undefined;
        const frame = window.requestAnimationFrame(() => {
            const heading = notificationSettingsHeadingRef.current;
            if (!heading) return;
            notificationSettingsFocusHandled.current = true;
            heading.scrollIntoView({ behavior: 'smooth', block: 'center' });
            heading.focus({ preventScroll: true });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [section, initialSection]);

    React.useEffect(() => {
        if (section !== 'orders' && section !== 'reviews') return undefined;
        let active = true;
        setDataLoading(true);
        setOrderLoadError('');
        setMessage('');
        setError('');
        const request = section === 'orders'
            ? Promise.all([
                api.get<{ orders: BuyerOrder[] }>('/api/orders'),
                api.get<{ reviews: BuyerReview[] }>('/api/buyer/reviews'),
            ]).then(([orderResponse, reviewResponse]) => {
                if (active) {
                    setOrders(orderResponse.data.orders);
                    setReviews(reviewResponse.data.reviews);
                }
            })
            : api.get<{ reviews: BuyerReview[] }>('/api/buyer/reviews').then((response) => { if (active) setReviews(response.data.reviews); });
        request.catch((requestError: any) => {
            if (active) {
                const message = requestError.userMessage ?? `Your ${section} could not be loaded.`;
                if (section === 'orders') setOrderLoadError(message);
                else setError(message);
            }
        }).finally(() => {
            if (active) setDataLoading(false);
        });
        return () => { active = false; };
    }, [orderRevision, section, user.id]);

    React.useEffect(() => {
        if (section !== 'settings') return undefined;
        let active = true;
        setAccountSettingsLoading(true);
        setError('');
        api.get<{ email_verified_at: string | null; preferences: Record<AccountPreference, boolean> }>('/api/profile/settings')
            .then((response) => {
                if (!active) return;
                setEmailVerifiedAt(response.data.email_verified_at);
                setAccountPreferences(response.data.preferences);
            })
            .catch((requestError: any) => {
                if (active) setError(requestError.userMessage ?? 'Account settings could not be loaded.');
            })
            .finally(() => {
                if (active) setAccountSettingsLoading(false);
            });
        return () => { active = false; };
    }, [section, user.id]);

    async function updateAccountPreference(preference: AccountPreference, enabled: boolean) {
        setSavingPreference(preference);
        setError('');
        setMessage('');
        try {
            const response = await api.put<{ preferences: Record<AccountPreference, boolean> }>('/api/profile/settings', {
                [preference]: enabled,
            });
            setAccountPreferences(response.data.preferences);
            setMessage('Account preference saved.');
        } catch (requestError: any) {
            const settingsError = requestError.userMessage ?? requestError.response?.data?.message ?? 'The account preference could not be saved.';
            setError(settingsError);
            showError(settingsError);
        } finally {
            setSavingPreference(null);
        }
    }

    async function claimReferral(event: React.FormEvent) {
        event.preventDefault();
        setReferralClaimBusy(true);
        setReferralMessage('');
        try {
            await initializeCsrf();
            await api.post('/api/seller/referrals/claim', { code: referralCode });
            setReferralCode('');
            setReferralMessage('Referral code recorded. Farmgate rewards remain disabled until an approved rewards policy is published.');
        } catch (requestError: any) {
            const claimError = requestError.userMessage ?? requestError.response?.data?.message ?? 'Referral code could not be claimed.';
            setReferralMessage(claimError);
        } finally {
            setReferralClaimBusy(false);
        }
    }

    async function refreshEmailVerification() {
        setAccountSettingsLoading(true);
        setError('');
        try {
            const response = await api.get<{ email_verified_at: string | null }>('/api/profile/settings');
            setEmailVerifiedAt(response.data.email_verified_at);
            setMessage(response.data.email_verified_at ? 'Your email is verified.' : 'Your email is not verified yet.');
        } catch (requestError: any) {
            const refreshError = requestError.userMessage ?? 'Email verification status could not be refreshed.';
            setError(refreshError);
            showError(refreshError);
        } finally {
            setAccountSettingsLoading(false);
        }
    }

    async function resendVerificationEmail() {
        setVerificationSending(true);
        setError('');
        setMessage('');
        try {
            const response = await api.post<{ message: string }>('/api/profile/email/verification-notification');
            setMessage(response.data.message);
            showSuccess(response.data.message);
        } catch (requestError: any) {
            const verificationError = requestError.userMessage ?? requestError.response?.data?.message ?? 'A verification email could not be sent.';
            setError(verificationError);
            showError(verificationError);
        } finally {
            setVerificationSending(false);
        }
    }

    async function sendPhoneVerificationCode() {
        if (!phoneValidation.validateForm().isValid) return;
        const normalizedPhoneNumber = normalizePhilippineMobileNumber(phoneNumber);
        if (!normalizedPhoneNumber) return;
        setPhoneVerificationBusy(true);
        setError('');
        setMessage('');
        try {
            const response = await api.post<{ message: string; user: User }>('/api/profile/phone/send', { phone_number: normalizedPhoneNumber });
            onUserUpdated(response.data.user);
            setMessage(response.data.message);
            showSuccess(response.data.message);
        } catch (requestError: any) {
            const fallbackMessage = 'A verification code could not be sent.';
            const appliedErrors = phoneValidation.applyBackendErrors(
                requestError.response?.data?.errors,
                { phoneNumber },
                requestError.userMessage ?? fallbackMessage,
            );
            if (appliedErrors.mappedFields.length === 0) {
                const verificationError = appliedErrors.formMessage ?? fallbackMessage;
                setError(verificationError);
                showError(verificationError);
            }
        } finally {
            setPhoneVerificationBusy(false);
        }
    }

    async function verifyPhoneNumber(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setPhoneVerificationBusy(true);
        setError('');
        setMessage('');
        try {
            const response = await api.post<{ message: string; user: User }>('/api/profile/phone/verify', { code: phoneCode });
            onUserUpdated(response.data.user);
            setPhoneCode('');
            setPhoneNumber(response.data.user.phone_number ?? '');
            setMessage(response.data.message);
            showSuccess(response.data.message);
        } catch (requestError: any) {
            const verificationError = requestError.userMessage ?? requestError.response?.data?.message ?? 'The verification code could not be confirmed.';
            setError(verificationError);
            showError(verificationError);
        } finally {
            setPhoneVerificationBusy(false);
        }
    }

    async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError('');
        setMessage('');
        if (!profileValidation.validateForm().isValid) return;
        setSaving(true);
        const submittedValues = { name, username };
        try {
            const response = await api.put<{ user: User }>('/api/profile', { name, username });
            onUserUpdated(response.data.user);
            setEditing(false);
            window.requestAnimationFrame(() => editProfileButtonRef.current?.focus());
            profileValidation.resetValidation();
            setMessage('Your profile has been updated.');
            showSuccess('Your profile has been updated.');
        } catch (requestError: any) {
            const fallbackMessage = 'We couldn’t save your changes. Please try again.';
            const appliedErrors = profileValidation.applyBackendErrors(
                requestError.response?.data?.errors,
                submittedValues,
                requestError.userMessage ?? fallbackMessage,
            );
            if (appliedErrors.mappedFields.length === 0) {
                const safeMessage = appliedErrors.formMessage ?? fallbackMessage;
                setError(safeMessage);
                showError(safeMessage);
            }
        } finally {
            setSaving(false);
        }
    }

    function cancelProfileEdit() {
        setName(user.name);
        setUsername(user.username ?? user.email.split('@')[0]);
        profileValidation.resetValidation();
        setEditing(false);
        window.requestAnimationFrame(() => editProfileButtonRef.current?.focus());
    }

    async function savePassword(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const confirmed = await confirmAction({ title: 'Change your password?', text: 'You will use the new password the next time you sign in.', confirmText: 'Change password' });
        if (!confirmed) return;
        setSaving(true);
        setError('');
        setMessage('');
        try {
            await api.put('/api/profile/password', { current_password: currentPassword, password: newPassword, password_confirmation: passwordConfirmation });
            setCurrentPassword('');
            setNewPassword('');
            setPasswordConfirmation('');
            setMessage('Password updated.');
            showSuccess('Password updated.');
        } catch (requestError: any) {
            const message = requestError.userMessage ?? requestError.response?.data?.message ?? 'The password could not be changed.';
            setError(message);
            showError(message);
        } finally {
            setSaving(false);
        }
    }

    async function uploadPhoto(file: File | null) {
        if (!file || saving || photoUploadInProgressRef.current) return;
        const validationError = imageUploadError(file);
        if (validationError) {
            setError(validationError);
            showError(validationError);
            return;
        }
        photoUploadInProgressRef.current = true;
        setSaving(true);
        setPhotoCandidate(file);
        setError('');
        setMessage('');
        let optimizedFile: File;
        try {
            optimizedFile = await compressProfileImage(file);
        } catch (compressionError: any) {
            const message = compressionError?.message ?? 'The profile photo could not be compressed.';
            setError(message);
            showError(message);
            setSaving(false);
            photoUploadInProgressRef.current = false;
            return;
        }
        setPhotoCandidate(optimizedFile);
        const formData = new FormData();
        formData.append('photo', optimizedFile);
        try {
            const response = await api.post<{ user: User }>('/api/profile/photo', formData);
            onUserUpdated(response.data.user);
            setPhotoCandidate(null);
            setMessage('Profile photo updated.');
            showSuccess('Profile photo updated.');
        } catch (requestError: any) {
            const message = requestError.userMessage ?? requestError.response?.data?.message ?? 'The photo could not be uploaded.';
            setError(message);
            showError(message);
        } finally {
            setSaving(false);
            photoUploadInProgressRef.current = false;
        }
    }

    async function removePhoto() {
        if (saving) return;
        const confirmed = await confirmAction({ title: 'Remove your profile photo?', confirmText: 'Remove photo', danger: true });
        if (!confirmed) return;
        setSaving(true);
        setError('');
        try {
            const response = await api.delete<{ user: User }>('/api/profile/photo');
            onUserUpdated(response.data.user);
            setMessage('Profile photo removed.');
            showSuccess('Profile photo removed.');
        } catch (requestError: any) {
            const message = requestError.userMessage ?? 'The photo could not be removed.';
            setError(message);
            showError(message);
        } finally {
            setSaving(false);
        }
    }

    async function cancelOrder(order: BuyerOrder) {
        const confirmed = await confirmAction({
            title: `Cancel order ${order.order_reference}?`,
            text: 'This will cancel your order and release the reserved livestock.',
            confirmText: 'Cancel order',
            danger: true,
        });
        if (!confirmed) return;

        setCancellingOrderId(order.id);
        setError('');
        setMessage('');
        try {
            const response = await api.patch<{ order: { status: string } }>(`/api/orders/${order.id}/status`, { status: 'CANCELLED' });
            setOrders((currentOrders) => currentOrders.map((currentOrder) => currentOrder.id === order.id
                ? { ...currentOrder, status: response.data.order.status }
                : currentOrder));
            setMessage(`Order ${order.order_reference} cancelled.`);
            showSuccess(`Order ${order.order_reference} cancelled.`);
        } catch (requestError: any) {
            const cancellationError = requestError.userMessage ?? requestError.response?.data?.message ?? 'The order could not be cancelled.';
            setError(cancellationError);
            showError(cancellationError);
        } finally {
            setCancellingOrderId(null);
        }
    }

    const selectedLabel = profileSections.find((item) => item.id === section)?.label ?? 'Profile';
    const unknownOrderStatuses = [...new Set(orders.map((order) => order.status).filter((status) => !knownOrderStatuses.has(status)))]
        .sort((left, right) => left.localeCompare(right))
        .map((status) => ({ id: `STATUS:${status}`, label: `Other: ${status.replaceAll('_', ' ')}` }));
    const orderFilterOptions = [...baseOrderFilters, ...unknownOrderStatuses];
    const filteredOrders = orders.filter((order) => {
        if (!orderMatchesFilter(order, orderFilter)) return false;

        const query = orderSearch.trim().toLocaleLowerCase();
        return !query || [
            order.order_reference,
            order.seller?.name,
            ...order.items.map((item) => item.listing?.name),
        ].some((value) => value?.toLocaleLowerCase().includes(query));
    });
    const filteredReviews = reviews.filter((review) => {
        const query = orderSearch.trim().toLocaleLowerCase();
        return !query || [
            review.review_reference,
            review.order?.order_reference,
            review.listing?.name,
            review.seller?.name,
            review.status,
            review.comment,
        ].some((value) => value?.toLocaleLowerCase().includes(query));
    });
    const orderLastPage = Math.max(1, Math.ceil(filteredOrders.length / buyerOrdersPageSize));
    const safeOrderPage = Math.min(orderPage, orderLastPage);
    const visibleOrders = filteredOrders.slice((safeOrderPage - 1) * buyerOrdersPageSize, safeOrderPage * buyerOrdersPageSize);
    const reviewLastPage = Math.max(1, Math.ceil(filteredReviews.length / buyerOrdersPageSize));
    const safeReviewPage = Math.min(reviewPage, reviewLastPage);
    const visibleReviews = filteredReviews.slice((safeReviewPage - 1) * buyerOrdersPageSize, safeReviewPage * buyerOrdersPageSize);

    function closeMobileMenu() {
        setMobileMenuOpen(false);
        if (mobileMenuOpen) mobileMenuButtonRef.current?.focus();
    }

    function selectProfileSection(item: ProfileSection) {
        setSection(item);
        setEditing(false);
        closeMobileMenu();
    }

    React.useEffect(() => {
        setOrderPage(1);
        setReviewPage(1);
    }, [orderFilter, orderSearch]);

    return <section className="buyer-profile-layout" aria-label="Buyer account">
        {mobileMenuOpen && <button className="buyer-profile-menu-backdrop" type="button" aria-label="Close account menu" tabIndex={-1} onClick={closeMobileMenu} />}
        <aside
            className={`buyer-profile-sidebar${mobileMenuOpen ? ' is-mobile-menu-open' : ''}`}
            id="buyer-profile-sidebar"
            aria-label={mobileMenuOpen ? undefined : 'Buyer account sections'}
            aria-labelledby={mobileMenuOpen ? 'buyer-profile-drawer-title' : undefined}
            aria-modal={mobileMenuOpen ? true : undefined}
            role={mobileMenuOpen ? 'dialog' : undefined}
            ref={profileSidebarRef}
            tabIndex={mobileMenuOpen ? -1 : undefined}
        >
            <div className="buyer-profile-drawer-header">
                <h2 id="buyer-profile-drawer-title">Account menu</h2>
                <button type="button" className="buyer-profile-drawer-close" aria-label="Close account menu" onClick={closeMobileMenu}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
                </button>
            </div>
            <div className="buyer-profile-identity">
                <ProfileAvatar user={user} />
                <div className="buyer-profile-identity-copy"><strong>{user.name}</strong><small>@{user.username ?? user.email.split('@')[0]}</small><button type="button" onClick={() => { selectProfileSection('profile'); setEditing(true); }}>Edit Profile</button></div>
            </div>
            <nav className="buyer-profile-navigation" aria-label="Account sections">
                <div className="buyer-profile-nav-group">
                    <h2><ProfileMenuIcon name="profile" /> My Account</h2>
                    {profileSections.slice(0, 4).map((item) => <button type="button" key={item.id} data-section={item.id} className={section === item.id ? 'active' : ''} aria-current={section === item.id ? 'page' : undefined} onClick={() => selectProfileSection(item.id)}><ProfileMenuIcon name={item.icon} /><span>{item.label}</span></button>)}
                </div>
                <div className="buyer-profile-nav-group">
                    <h2><ProfileMenuIcon name="orders" /> My Purchases</h2>
                    {profileSections.slice(4).map((item) => <button type="button" key={item.id} data-section={item.id} className={section === item.id ? 'active' : ''} aria-current={section === item.id ? 'page' : undefined} onClick={() => selectProfileSection(item.id)}><ProfileMenuIcon name={item.icon} /><span>{item.label}</span></button>)}
                </div>
            </nav>
            <div className="buyer-sidebar-leaves" aria-hidden="true">
                <svg viewBox="0 0 240 65">
                    <path d="M240 65Q165 12 65 65" stroke="#a7c49f" strokeWidth="1.5" fill="none" />
                    <path d="M220 51Q205 10 175 6Q172 37 220 51Z" fill="#e7efe0" />
                    <path d="M180 39Q155 7 129 13Q132 40 180 39Z" fill="#dce9d5" />
                    <path d="M135 43Q105 12 80 23Q92 52 135 43Z" fill="#e7efe0" />
                    <path d="M65 65Q33 25 3 29Q12 59 65 65Z" fill="#dce9d5" />
                </svg>
            </div>
            <AccountSwitcher currentRole="BUYER" onSwitchAccount={onSwitchAccount} />
            <button className="buyer-profile-logout" type="button" onClick={onLogout}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10 4H5v16h5" /><path d="M9 12h12m-4-4 4 4-4 4" /></svg>
                <span>Log out</span>
            </button>
        </aside>

        <section className="buyer-profile-main" aria-labelledby="buyer-profile-title">
                <header className="buyer-profile-heading"><h1 id="buyer-profile-title">{section === 'profile' ? 'My Profile' : selectedLabel}<FeatureIntroductionButton featureKey="buyer.account" role="BUYER" /></h1><div className="buyer-profile-heading-actions">{section === 'profile' && <button ref={editProfileButtonRef} type="button" className="buyer-profile-edit" onClick={() => setEditing(true)}>Edit profile</button>}<button ref={mobileMenuButtonRef} type="button" className="buyer-profile-menu-toggle" aria-label="Open account menu" aria-expanded={mobileMenuOpen} aria-controls="buyer-profile-sidebar" onClick={() => setMobileMenuOpen(true)}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg><span>Menu</span></button></div></header>

            <div className="buyer-profile-content">
                {section === 'profile' && <>
                        <section className="buyer-profile-banner" aria-label="Buyer profile information">
                            <div className="buyer-profile-banner-art" aria-hidden="true" />
                            <ProfileAvatar user={user} large />
                            <div className="profile-banner-copy">
                                <strong className="profile-banner-name">{user.name}</strong>
                                <span className="profile-banner-username">@{user.username ?? user.email.split('@')[0]}</span>
                                <span className="profile-role"><ProfileMenuIcon name="profile" />Buyer</span>
                            </div>
                        </section>
                        <div className="buyer-profile-content-grid">
                            <section className="profile-card buyer-profile-fields">
                                <header className="profile-card-header"><h2>Personal information</h2><ProfileMenuIcon name="profile" /></header>
                                <dl className="buyer-profile-details">
                                    <div className="profile-detail-row"><span className="profile-detail-icon"><ProfileFieldIcon name="user" /></span><div className="profile-detail-copy"><dt>Full name</dt><dd>{user.name || 'Not added yet'}</dd></div></div>
                                    <div className="profile-detail-row"><span className="profile-detail-icon"><ProfileFieldIcon name="user" /></span><div className="profile-detail-copy"><dt>Username</dt><dd>{user.username ?? user.email.split('@')[0] ?? 'Not added yet'}</dd></div></div>
                                    <div className="profile-detail-row"><span className="profile-detail-icon"><ProfileFieldIcon name="email" /></span><div className="profile-detail-copy"><dt>Email address</dt><dd>{user.email}<span className={`profile-verification${(emailVerifiedAt ?? user.email_verified_at) ? ' verified' : ''}`}>{(emailVerifiedAt ?? user.email_verified_at) ? 'Verified' : 'Not verified'}</span></dd></div></div>
                                    <div className="profile-detail-row"><span className="profile-detail-icon"><ProfileFieldIcon name="phone" /></span><div className="profile-detail-copy"><dt>Phone number</dt><dd>{user.phone_number || 'Not added yet'}{user.phone_number && <span className={`profile-verification${user.phone_verified_at ? ' verified' : ''}`}>{user.phone_verified_at ? 'Verified' : 'Not verified'}</span>}</dd></div></div>
                                    <div className="profile-detail-row"><span className="profile-detail-icon"><ProfileFieldIcon name="calendar" /></span><div className="profile-detail-copy"><dt>Member since</dt><dd>{memberSince(user.created_at)}</dd></div></div>
                                </dl>
                            </section>
                            <div className="buyer-profile-side-cards">
                                <section className="profile-card buyer-profile-photo-panel" aria-labelledby="buyer-profile-photo-heading">
                                    <header className="profile-card-header"><h2 id="buyer-profile-photo-heading">Profile photo</h2></header>
                                    <ProfileAvatar user={user} large />
                                    <FileDropzone label="Profile photo" accept="image/jpeg,image/png,image/webp" disabled={saving} buttonLabel={saving ? 'Uploading...' : 'Change photo'} onFiles={(files) => void uploadPhoto(files[0] ?? null)} helperText={IMAGE_UPLOAD_HINT} />
                                    <ImageUploadPreview file={photoCandidate} alt="Selected profile photo preview" />
                                    {user.profile_photo_url && <button className="buyer-profile-remove-photo" type="button" onClick={removePhoto} disabled={saving}>Remove photo</button>}
                                </section>
                                <section className="profile-card buyer-profile-security" aria-labelledby="buyer-profile-security-heading">
                                    <header className="profile-card-header"><h2 id="buyer-profile-security-heading">Account security</h2><ProfileMenuIcon name="password" /></header>
                                    <div className="buyer-profile-security-rows">
                                        <div><span>Email verification</span><strong className={`profile-verification${(emailVerifiedAt ?? user.email_verified_at) ? ' verified' : ''}`}>{(emailVerifiedAt ?? user.email_verified_at) ? 'Verified' : 'Not verified'}</strong><button type="button" onClick={() => selectProfileSection('settings')}>Manage</button></div>
                                        <div><span>Phone number</span><strong>{user.phone_verified_at ? 'Verified' : user.phone_number ? 'Not verified' : 'Not added yet'}</strong><button type="button" onClick={() => selectProfileSection('settings')}>{user.phone_number ? 'Edit' : 'Add'}</button></div>
                                        <div><span>Password</span><strong>{user.password_setup_complete === false ? 'Set up password' : 'Manage password'}</strong><button type="button" onClick={() => selectProfileSection('password')}>{user.password_setup_complete === false ? 'Set up' : 'Change'}</button></div>
                                    </div>
                                </section>
                            </div>
                        </div>
                </>}

                {section === 'password' && <form className="buyer-password-form" onSubmit={savePassword}>
                    {user.password_setup_complete !== false && <label>Current password<input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label>}
                    <label>New password<input type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></label>
                    <label>Confirm new password<input type="password" autoComplete="new-password" minLength={8} value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} required /></label>
                    <button type="submit" disabled={saving}>{saving ? 'Updating...' : 'Update password'}</button>
                </form>}

                {section === 'addresses' && <BuyerAddresses onError={setError} />}
                {section === 'settings' && <div className="buyer-account-settings">
                    <section className="buyer-account-settings-card" aria-labelledby="phone-verification-heading">
                        <p className="eyebrow">Account security</p><h2 id="phone-verification-heading">Phone verification</h2>
                        <p>Confirm a Philippine mobile number to keep your account contact details accurate.</p>
                        <span className={`profile-verification${user.phone_verified_at ? ' verified' : ''}`}>{user.phone_verified_at ? `Verified${new Date(user.phone_verified_at).toLocaleDateString() ? ` on ${new Date(user.phone_verified_at).toLocaleDateString()}` : ''}` : 'Not verified'}</span>
                        <ValidatedField name="phoneNumber" label="Phone number" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="09XXXXXXXXX or +639XXXXXXXXX" value={phoneNumber} onChange={(value) => { phoneValidation.markFieldChanged('phoneNumber'); setPhoneNumber(value); }} validate={phoneValidation.validatorFor('phoneNumber')} serverError={phoneValidation.serverErrors.phoneNumber} />
                        <div className="buyer-account-settings-actions">
                            <button type="button" disabled={phoneVerificationBusy || !phoneValidation.isValid || (user.phone_number === phoneNumber && Boolean(user.phone_verified_at))} onClick={() => void sendPhoneVerificationCode()}>{phoneVerificationBusy ? 'Sending...' : user.phone_number === phoneNumber && user.phone_verified_at ? 'Phone verified' : user.phone_number === phoneNumber ? 'Send / resend code' : 'Verify this number'}</button>
                        </div>
                        {!user.phone_verified_at && <form onSubmit={verifyPhoneNumber}>
                            <label>Six-digit code
                                <input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={phoneCode} onChange={(event) => setPhoneCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required />
                            </label>
                            <button type="submit" disabled={phoneVerificationBusy || phoneCode.length !== 6}>{phoneVerificationBusy ? 'Checking...' : 'Verify phone number'}</button>
                            <p className="buyer-account-settings-help">Codes expire after 10 minutes. Use Send / resend code to receive a new one.</p>
                        </form>}
                    </section>
                    <section className="buyer-account-settings-card" aria-labelledby="verification-heading">
                        <p className="eyebrow">Account security</p><h2 id="verification-heading">Email verification</h2>
                        <p>{user.email}</p>
                        <span className={`profile-verification${emailVerifiedAt ? ' verified' : ''}`}>{emailVerifiedAt ? `Verified${new Date(emailVerifiedAt).toLocaleDateString() ? ` on ${new Date(emailVerifiedAt).toLocaleDateString()}` : ''}` : 'Not verified'}</span>
                        <div className="buyer-account-settings-actions">
                            <button type="button" disabled={accountSettingsLoading} onClick={() => void refreshEmailVerification()}>{accountSettingsLoading ? 'Checking...' : 'Refresh status'}</button>
                            {!emailVerifiedAt && <button type="button" disabled={verificationSending} onClick={() => void resendVerificationEmail()}>{verificationSending ? 'Sending...' : 'Resend verification email'}</button>}
                        </div>
                        {!emailVerifiedAt && <p className="buyer-account-settings-help">Open the verification link sent to your email, then refresh this status.</p>}
                    </section>
                    <section className="buyer-account-settings-card" aria-labelledby="device-notifications-heading">
                        <p className="eyebrow">Notifications</p><h2 id="device-notifications-heading" ref={notificationSettingsHeadingRef} tabIndex={-1} className="buyer-notification-settings-target">Device notifications</h2>
                        <NotificationDeviceSettings />
                    </section>
                    {accountSettingsLoading ? <LoadingSkeleton variant="detail" count={2} label="Loading account settings" /> : <>
                        <FeatureGuidesSettings role="BUYER" />
                        <section className="buyer-account-settings-card" aria-labelledby="notifications-heading">
                            <p className="eyebrow">Notifications</p><h2 id="notifications-heading">Choose what updates you receive</h2>
                            <label className="buyer-account-setting-toggle"><span><strong>Order updates</strong><small>Optional browser alerts for order changes. Required transaction emails and important in-app updates stay on.</small></span><input type="checkbox" checked={accountPreferences.order_notifications} disabled={savingPreference !== null} onChange={(event) => void updateAccountPreference('order_notifications', event.target.checked)} /></label>
                            <label className="buyer-account-setting-toggle"><span><strong>New chat messages</strong><small>Optional email and browser alerts. In-app messages and attention notices always remain available.</small></span><input type="checkbox" checked={accountPreferences.chat_notifications} disabled={savingPreference !== null} onChange={(event) => void updateAccountPreference('chat_notifications', event.target.checked)} /></label>
                            <label className="buyer-account-setting-toggle"><span><strong>Event and promotion updates</strong><small>Optional email and browser alerts about Farmgate calendar changes.</small></span><input type="checkbox" checked={accountPreferences.event_notifications} disabled={savingPreference !== null} onChange={(event) => void updateAccountPreference('event_notifications', event.target.checked)} /></label>
                            <label className="buyer-account-setting-toggle"><span><strong>Shop announcements</strong><small>Optional updates from shops you follow. Off by default; change this at any time.</small></span><input type="checkbox" checked={accountPreferences.shop_announcement_notifications} disabled={savingPreference !== null} onChange={(event) => void updateAccountPreference('shop_announcement_notifications', event.target.checked)} /></label>
                        </section>
                        <section className="buyer-account-settings-card" aria-labelledby="referral-heading">
                            <p className="eyebrow">Farmgate community</p><h2 id="referral-heading">Use a seller referral code</h2>
                            <p>Claim a seller referral code before placing your first order. Rewards are not enabled.</p>
                            <form onSubmit={(event) => void claimReferral(event)}>
                                <label>Referral code<input autoComplete="off" maxLength={24} required value={referralCode} onChange={(event) => setReferralCode(event.target.value)} /></label>
                                <button type="submit" disabled={referralClaimBusy || !referralCode.trim()}>{referralClaimBusy ? 'Checking…' : 'Claim code'}</button>
                            </form>
                            {referralMessage && <p role="status">{referralMessage}</p>}
                        </section>
                        <section className="buyer-account-settings-card" aria-labelledby="privacy-heading">
                            <p className="eyebrow">Privacy</p><h2 id="privacy-heading">Direct messages</h2>
                            <label className="buyer-account-setting-toggle"><span><strong>Allow direct messages</strong><small>When off, other users cannot start or continue a direct conversation with you. Existing orders and listing interests still determine buyer–seller eligibility.</small></span><input type="checkbox" checked={accountPreferences.allow_direct_messages} disabled={savingPreference !== null} onChange={(event) => void updateAccountPreference('allow_direct_messages', event.target.checked)} /></label>
                        </section>
                    </>}
                    <FarmgateHelpLegal />
                </div>}

                {section === 'orders' && <div className="buyer-order-history">
                    <ExpandableFilters initialExpanded hideToggle activeFilterCount={Number(orderFilter !== 'ALL') + Number(Boolean(orderSearch.trim()))} onReset={() => { setOrderFilter('ALL'); setOrderSearch(''); setOrderPage(1); }}>
                        <nav className="buyer-order-filters" aria-label="Filter orders" role="tablist">
                            {orderFilterOptions.map((filter) => <button type="button" role="tab" aria-selected={orderFilter === filter.id} className={orderFilter === filter.id ? 'active' : ''} key={filter.id} onClick={() => setOrderFilter(filter.id)}>{filter.label}</button>)}
                        </nav>
                    </ExpandableFilters>
                    <div className="buyer-orders-tools">
                        <label><span className="sr-only">{orderFilter === 'REVIEWS' ? 'Search reviews by reference, order, listing, seller, or text' : 'Search orders by reference, seller, or livestock'}</span><input type="search" value={orderSearch} onChange={(event) => setOrderSearch(event.target.value)} placeholder={orderFilter === 'REVIEWS' ? 'Search reviews, orders, listings, or sellers' : 'Search orders, sellers, or livestock'} /></label>
                        <p className="buyer-orders-count" aria-live="polite">
                            {orderFilter === 'REVIEWS'
                                ? `${filteredReviews.length} ${filteredReviews.length === 1 ? 'review' : 'reviews'}`
                                : `${filteredOrders.length === 0 ? '0 orders' : `${(safeOrderPage - 1) * buyerOrdersPageSize + 1}–${Math.min(safeOrderPage * buyerOrdersPageSize, filteredOrders.length)} of ${filteredOrders.length} orders`}`}
                        </p>
                    </div>
                    {orderFilter === 'REVIEWS'
                        ? dataLoading ? <LoadingSkeleton variant="cards" count={3} label="Loading reviews" />
                            : orderLoadError ? <div className="buyer-orders-error" role="alert"><p>{orderLoadError}</p><button type="button" onClick={() => setOrderRevision((revision) => revision + 1)}>Try again</button></div>
                                : filteredReviews.length ? <>
                                    <div className="buyer-profile-records">{visibleReviews.map((review) => <BuyerReviewCard key={review.id} review={review} />)}</div>
                                    <div className="buyer-order-pagination">
                                        <span aria-live="polite">Page {safeReviewPage} of {reviewLastPage} · {filteredReviews.length} results</span>
                                        <Pagination page={safeReviewPage} lastPage={reviewLastPage} onChange={setReviewPage} label="Review pages" />
                                    </div>
                                </> : <div className="buyer-orders-empty"><span className="buyer-orders-empty-icon" aria-hidden="true">★</span><h2>No reviews found</h2><p>{orderSearch.trim() ? 'No reviews match your search.' : 'You haven’t reviewed any completed orders yet.'}</p></div>
                        : <>
                            {dataLoading ? <LoadingSkeleton variant="cards" count={3} label="Loading orders" />
                                : orderLoadError ? <div className="buyer-orders-error" role="alert"><p>{orderLoadError}</p><button type="button" onClick={() => setOrderRevision((revision) => revision + 1)}>Try again</button></div>
                                    : filteredOrders.length ? <>
                                        <div className="buyer-order-list-scroll" role="region" aria-label="Your filtered orders" tabIndex={0}>
                                            <div className="buyer-order-list">
                                                {visibleOrders.map((order) => <article className="buyer-order-card" key={order.id}>
                                                    <header><div><span className="buyer-order-reference">Order {order.order_reference}</span><time dateTime={order.created_at}>{memberSince(order.created_at)}</time></div><span className={`buyer-order-status status-${displayOrderStatus(order).toLowerCase().replaceAll(' ', '_')}`}>{displayOrderStatus(order)}</span></header>
                                                    <p className="buyer-order-items">{order.items.map((item) => `${item.quantity} × ${item.listing?.name ?? 'Removed listing'}`).join(', ')}</p>
                                                    <p className="buyer-order-listing-count">{order.items.length} {order.items.length === 1 ? 'listing' : 'listings'} · total quantity {order.items.reduce((quantity, item) => quantity + item.quantity, 0)}</p>
                                                    {order.cod_payment && <p className="buyer-order-cod-status">COD · PHP {Number(order.cod_payment.amount_due).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {codPaymentStatusLabel(order.cod_payment.status)}</p>}
                                                    {hasDeliveryAwaitingOrderCompletion(order) && <p className="buyer-order-delivery-status">Delivery status: Delivered</p>}
                                                    <footer><span>{order.seller?.name ? `Seller: ${order.seller.name}` : `${order.items.length} ${order.items.length === 1 ? 'livestock listing' : 'livestock listings'}`}</span><strong>PHP {Number(order.total_amount).toLocaleString()}</strong><ViewDetailsAction contextLabel={`order ${order.order_reference}`} onClick={() => onOpenOrder(order.id)} />{order.buyer_can_cancel && <Button className="buyer-order-cancel" variant="destructive" type="button" onClick={() => void cancelOrder(order)} disabled={cancellingOrderId !== null} loading={cancellingOrderId === order.id} aria-label={`Cancel order ${order.order_reference}`}>{cancellingOrderId === order.id ? 'Cancelling...' : 'Cancel order'}</Button>}</footer>
                                                    {order.buyer_cancellation_blocked_reason && <p className="buyer-order-cancellation-note">{order.buyer_cancellation_blocked_reason}</p>}
                                                </article>)}
                                            </div>
                                        </div>
                                        <div className="buyer-order-pagination">
                                            <span aria-live="polite">Page {safeOrderPage} of {orderLastPage} · {filteredOrders.length} results</span>
                                            <Pagination page={safeOrderPage} lastPage={orderLastPage} onChange={setOrderPage} label="Order pages" />
                                        </div>
                                    </> : <div className="buyer-orders-empty"><svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M7 18h34l-3 19H10L7 18Z" /><path d="m7 18 8-10h18l8 10M19 24a5 5 0 0 0 10 0" /></svg><h2>No orders found</h2><p>{orderSearch.trim() ? 'No orders match your search and status filter.' : orders.length ? 'There are no orders in this status yet.' : 'You haven’t placed any orders yet.'}</p>{orders.length === 0 && <button type="button" onClick={onNavigateHome}>Start shopping</button>}</div>}
                        </>}
                </div>}

                {section === 'reviews' && <div className="buyer-profile-records">{dataLoading ? <p>Loading reviews...</p> : reviews.length ? reviews.map((review) => <BuyerReviewCard key={review.id} review={review} />) : <div className="buyer-profile-empty"><ProfileMenuIcon name="reviews" /><h2>No reviews yet</h2><p>Reviews you write after completing an order will appear here.</p></div>}</div>}
            </div>
            {error && <p className="buyer-profile-message error" role="alert">{error}</p>}
            {message && <p className="buyer-profile-message success" role="status">{message}</p>}
            {editing && <div className="buyer-profile-edit-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) cancelProfileEdit(); }}>
                <div className="buyer-profile-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="buyer-profile-edit-title" ref={editProfileDialogRef}>
                    <header><div><h2 id="buyer-profile-edit-title">Edit profile</h2><p>Update your account name and username.</p></div><button type="button" aria-label="Close edit profile" onClick={cancelProfileEdit}>×</button></header>
                    <form className="buyer-profile-form" noValidate onSubmit={(event) => void saveProfile(event)}>
                        <ValidatedField name="name" inputRef={editProfileNameRef} label="Full name" autoComplete="name" value={name} onChange={(value) => { profileValidation.markFieldChanged('name'); setName(value); }} validate={profileValidation.validatorFor('name')} serverError={profileValidation.serverErrors.name} required />
                        <ValidatedField name="username" label="Username" autoComplete="username" value={username} onChange={(value) => { profileValidation.markFieldChanged('username'); setUsername(value); }} validate={profileValidation.validatorFor('username')} serverError={profileValidation.serverErrors.username} required />
                        {profileValidation.formError && <p className="buyer-profile-message error" role="alert">{profileValidation.formError}</p>}
                        <footer><button type="button" className="buyer-profile-cancel-edit" onClick={cancelProfileEdit} disabled={saving}>Cancel</button><button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</button></footer>
                    </form>
                </div>
            </div>}
        </section>
    </section>;
}