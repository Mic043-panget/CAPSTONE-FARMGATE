import React from 'react';
import { createRoot } from 'react-dom/client';

import { BuyerCart } from './features/buyer/BuyerCart';
import { CheckoutPage } from './features/buyer/CheckoutPage';
import { ListingDetails } from './features/buyer/ListingDetails';
import { ProductBrowsePage } from './features/buyer/ProductBrowsePage';
import { NotificationsPage } from './features/buyer/NotificationsPage';
import { RiderRegistrationPage } from './features/rider/RiderRegistrationPage';
import { AIChatPage } from './features/shared/AIChatPage';
import { GuestAIChatPage } from './features/shared/GuestAIChatPage';
import { PromotionsPage } from './features/shared/PromotionsPage';
import { SellerShopPage } from './features/shared/SellerShopPage';
import { SellerAccountForm } from './features/shared/SellerAccountForm';
import { OrderVerificationPage } from './features/shared/OrderVerificationPage';
import { MobileBottomNavigation } from './features/shared/RoleMobileBottomNavigation';
import { FarmgateBrand } from './features/shared/FarmgateBrand';
import {
    FarmgateHelpLegal,
    FarmgateLegalInformation,
    FarmgatePageBottomLegal,
    farmgateLegalPageFromHash,
    type FarmgateLegalPage,
} from './features/shared/FarmgateLegalInformation';
import api, { initializeCsrf } from './lib/api';
import { confirmAction, showError, showInfo, showSuccess } from './lib/alerts';
import type { Category, Listing, User } from './shared/types';
import { InstallFarmgatePrompt, useInstallFarmgatePrompt } from './shared/components/InstallFarmgatePrompt';
import { ListingCardInsights } from './shared/components/ListingCardInsights';
import { ExpandableFilters } from './shared/components/ExpandableFilters';
import { AppErrorBoundary } from './shared/components/AppErrorBoundary';
import { ValidatedField } from './shared/components/ValidatedField';
import { useFormValidation } from './shared/hooks/useFormValidation';
import { usePasswordPolicy } from './shared/hooks/usePasswordPolicy';
import { useListingDeliveryEstimates } from './shared/hooks/useListingDeliveryEstimates';
import { NavigationBadge, navigationBadgeLabel } from './shared/components/NavigationBadge';
import { RequestProgress } from './shared/components/RequestProgress';
import { AppIntro } from './shared/components/AppIntro';
import { requestBuyerCoordinates } from './shared/geolocation';
import { ForgotPasswordForm, PasswordResetPage } from './shared/components/PasswordReset';
import { isRunningAsPWA } from './shared/pwa';
import { FeatureIntroductionButton, FeatureIntroductionHost } from './shared/components/FeatureIntroduction';
import type { FeatureIntroductionKey } from './shared/featureIntroductions';
import {
    email as validateEmail,
    password as validatePassword,
    passwordConfirmation as validatePasswordConfirmation,
    philippineMobileNumber,
    required,
} from './shared/validation';
import './app.css';
import './account-workflows.css';

const installedPwa = isRunningAsPWA();
document.documentElement.classList.toggle('is-pwa', installedPwa);

const BuyerProfile = React.lazy(() => import('./features/buyer/BuyerProfile').then((module) => ({ default: module.BuyerProfile })));
const OrderDetailsPage = React.lazy(() => import('./features/buyer/OrderDetailsPage').then((module) => ({ default: module.OrderDetailsPage })));
const AdminWorkspace = React.lazy(() => import('./features/admin/AdminWorkspace').then((module) => ({ default: module.AdminWorkspace })));
const RiderDashboard = React.lazy(() => import('./features/rider/RiderDashboard').then((module) => ({ default: module.RiderDashboard })));
const SellerWorkspace = React.lazy(() => import('./features/seller/SellerWorkspace').then((module) => ({ default: module.SellerWorkspace })));

function WorkspaceLoading({ workspace }: { workspace: string }) {
    return <main className="app-shell" aria-busy="true">
        <p className="buyer-orders-loading" role="status">Loading {workspace}…</p>
    </main>;
}

type MarketplaceView = 'all' | 'top' | 'newest' | 'promotions';
type BuyerTab = 'home' | 'promotions' | 'chats' | 'notifications' | 'profile';
type PromotionsTab = 'all' | 'discounts' | 'special-deals' | 'events';
type AiListingSearchFilters = {
    keywords: string | null;
    category_id: number | null;
    sex: 'male' | 'female' | null;
    min_age_months: number | null;
    max_age_months: number | null;
    min_price: number | null;
    max_price: number | null;
    min_estimated_weight_kg: number | null;
    max_estimated_weight_kg: number | null;
    min_quantity: number | null;
    max_quantity: number | null;
    quantity_unit: 'HEAD' | 'KG' | null;
    quantity_intent: 'ORDER' | 'AVAILABLE' | null;
    interpretation_note: string | null;
    pricing_type: 'PER_HEAD' | 'PER_KILO' | null;
    sort: 'newest' | 'price_asc' | 'price_desc';
};
type ListingBrowseContext = { kind: 'marketplace' } | { kind: 'fixed'; listings: Listing[] };
type LoginRole = 'buyer' | 'seller' | 'rider';
const pesoPrice = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2 });

function requestedLoginRole(): LoginRole {
    const role = new URLSearchParams(window.location.search).get('login_role');
    return role === 'seller' || role === 'rider' ? role : 'buyer';
}

function formatListingAge(months: number): string {
    const years = Math.floor(months / 12);
    const remainingMonths = months % 12;

    return [
        years > 0 ? `${years} ${years === 1 ? 'year' : 'years'}` : null,
        remainingMonths > 0 ? `${remainingMonths} ${remainingMonths === 1 ? 'month' : 'months'}` : null,
    ].filter(Boolean).join(' ') || '0 months';
}

const buyerNavigation: { id: BuyerTab; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'promotions', label: 'Promotions' },
    { id: 'chats', label: 'Chats' },
    { id: 'notifications', label: 'Notification' },
    { id: 'profile', label: 'Profile' },
];

function buyerTabFromHash(hash: string): BuyerTab {
    if (hash === '#calendar' || /^#calendar\/(?:event|promotion)\/\d+$/.test(hash)) return 'promotions';
    if (hash === '#assistant') return 'chats';
    if (hash === '#events' || hash === '#special-deals' || /^#promotions(?:\/|$)/.test(hash)) return 'promotions';
    if (/^#order\/\d+$/.test(hash)) return 'profile';
    if (/^#chats(?:\/\d+)?(?:\/order\/\d+)?$/.test(hash)) return 'chats';
    if (hash === '#chats' || hash === '#notifications' || hash === '#profile') {
        return hash.slice(1) as BuyerTab;
    }

    return 'home';
}

function BuyerNavigationIcon({ name }: { name: BuyerTab }) {
    const paths: Record<BuyerTab, React.ReactNode> = {
        home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
        promotions: <><path d="M19 5 5 19M7 7h.01M17 17h.01" /><circle cx="7" cy="7" r="3" /><circle cx="17" cy="17" r="3" /></>,
        chats: <><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" /></>,
        notifications: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
        profile: <><circle cx="12" cy="8" r="4" /><path d="M5 21a7 7 0 0 1 14 0" /></>,
    };

    return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

type MarketplaceIconName = 'livestock' | 'categories' | 'top' | 'promotion' | 'new' | 'fresh';

function MarketplaceNavIcon({ name }: { name: MarketplaceIconName }) {
    const paths: Record<MarketplaceIconName, React.ReactNode> = {
        livestock: <><path d="M5 8 3 6v5l3 2m13-5 2-2v5l-3 2M6 9c0-2 2-3 6-3s6 1 6 3v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z" /><path d="m8 6-1-3m9 3 1-3M9 12h.01M15 12h.01M10 16h4" /></>,
        categories: <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>,
        top: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3Z" />,
        promotion: <><path d="M4 5h7l9 9-6 6-10-10V5Z" /><circle cx="8" cy="9" r="1" /></>,
        new: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 3V2m8 1V2M8 9h8m-8 4h3m5 1v6m-3-3h6" /></>,
        fresh: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z" /></>,
    };

    return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function marketplaceViewFromHash(hash: string): MarketplaceView {
    if (hash === '#top-products') return 'top';
    if (hash === '#new-products') return 'newest';
    if (hash === '#promotions' || hash === '#special-deals') return 'promotions';
    return 'all';
}

function promotionsTabFromHash(hash: string): PromotionsTab {
    if (hash === '#calendar' || /^#calendar\/(?:event|promotion)\/\d+$/.test(hash) || hash === '#events' || hash === '#promotions/events') return 'events';
    const promotionDetail = /^#promotions\/(all|discounts|special-deals)\/promotion\/\d+$/.exec(hash);
    if (promotionDetail) return promotionDetail[1] as PromotionsTab;
    if (hash === '#special-deals' || hash === '#promotions/special-deals') return 'special-deals';
    if (hash === '#promotions/discounts') return 'discounts';
    return 'all';
}

function listingIdFromHash(hash: string): number | null {
    const match = /^#listing\/(\d+)$/.exec(hash);
    return match ? Number(match[1]) : null;
}

function browseListingIdFromHash(hash: string): number | null {
    const match = /^#browse-listing\/(\d+)$/.exec(hash);
    return match ? Number(match[1]) : null;
}

function sellerShopIdFromHash(hash: string): number | null {
    const match = /^#shop\/(\d+)$/.exec(hash);
    return match ? Number(match[1]) : null;
}

function orderIdFromHash(hash: string): number | null {
    const match = /^#order\/(\d+)$/.exec(hash);
    return match ? Number(match[1]) : null;
}

function orderReferenceFromHash(hash: string): string | null {
    const match = /^#verify\/(FG-(?:[A-Z]{2}-S\d{5,}-P\d{5,}-[23456789A-HJ-NP-Z]{16}|[A-F0-9]{32}))$/i.exec(hash);
    return match?.[1].toUpperCase() ?? null;
}

function chatDetailsFromHash(hash: string): { conversationId: number | null; orderId: number | null } {
    const match = /^#chats(?:\/(\d+))?(?:\/order\/(\d+))?$/.exec(hash);
    return {
        conversationId: match?.[1] ? Number(match[1]) : null,
        orderId: match?.[2] ? Number(match[2]) : null,
    };
}

function MarketplaceShowcaseCard({ kind, listings, fallbackImage, emptyMessage, onOpenListing, onViewAll }: {
    kind: 'new' | 'promotion';
    listings: Listing[];
    fallbackImage: { url: string; alt: string };
    emptyMessage?: string;
    onOpenListing: (listingId: number, listings: Listing[]) => void;
    onViewAll: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}) {
    const [activeIndex, setActiveIndex] = React.useState(0);
    const [paused, setPaused] = React.useState(false);
    const isPromotion = kind === 'promotion';
    const title = isPromotion ? 'Promos & deals' : 'New livestock';
    const eyebrow = isPromotion ? 'Limited-time offers' : 'Fresh from local farms';
    const activeListing = listings.length ? listings[activeIndex % listings.length] : null;
    const activeImage = activeListing?.images[0]
        ? { url: activeListing.images[0].url, alt: activeListing.images[0].alt_text ?? activeListing.name }
        : fallbackImage;
    const rawPrice = activeListing
        ? Number(activeListing.current_price ?? (activeListing.pricing_type === 'PER_KILO' ? activeListing.price_per_kilo : activeListing.price_per_head))
        : null;
    const unitPrice = rawPrice !== null && Number.isFinite(rawPrice) ? rawPrice : null;
    const promotionValue = activeListing?.promotion
        ? activeListing.promotion.discount_type === 'PERCENTAGE'
            ? `${activeListing.promotion.discount_value}% off`
            : `${pesoPrice.format(Number(activeListing.promotion.discount_value))} off`
        : null;

    React.useEffect(() => {
        setActiveIndex(0);
    }, [listings.length]);

    React.useEffect(() => {
        if (paused || listings.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
        const timer = window.setInterval(() => setActiveIndex((index) => (index + 1) % listings.length), 5000);
        return () => window.clearInterval(timer);
    }, [listings.length, paused]);

    function moveSlide(direction: number) {
        setActiveIndex((index) => (index + direction + listings.length) % listings.length);
    }

    return <article
        className={`promo-side-card promo-showcase-card${isPromotion ? ' is-promotion' : ' is-new-listings'}`}
        aria-label={title}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
        }}
    >
        <img key={`${activeListing?.id ?? kind}-${activeImage.url}`} src={activeImage.url} alt={activeImage.alt} loading="lazy" />
        <span className="promo-showcase-shade" aria-hidden="true" />
        <div className="promo-side-copy">
            <span className="eyebrow">{eyebrow}</span>
            <strong>{activeListing?.name ?? title}</strong>
            <span>{activeListing
                ? `${isPromotion ? `${activeListing.promotion?.name ?? 'Special offer'}${promotionValue ? ` · ${promotionValue}` : ''}` : activeListing.category.name} · ${unitPrice === null ? 'See price' : `${pesoPrice.format(unitPrice)} / ${activeListing.pricing_type === 'PER_KILO' ? 'kg' : 'head'}`}`
                : emptyMessage ?? (isPromotion ? 'Browse current seller offers' : 'Explore the latest livestock')} <b aria-hidden="true">→</b></span>
            <div className="promo-showcase-controls">
                {listings.length > 1 && <>
                    <button type="button" aria-label={`Previous ${title.toLowerCase()}`} onClick={() => moveSlide(-1)}>{'<'}</button>
                    <span aria-live="polite">{activeIndex + 1} / {listings.length}</span>
                    <button type="button" aria-label={`Next ${title.toLowerCase()}`} onClick={() => moveSlide(1)}>{'>'}</button>
                </>}
                {activeListing
                    ? <a href={`#browse-listing/${activeListing.id}`} onClick={(event) => { event.preventDefault(); onOpenListing(activeListing.id, listings); }}>View listing</a>
                    : <a href={isPromotion ? '#promotions' : '#new-products'} onClick={onViewAll}>{isPromotion ? 'Explore promotions' : 'See new listings'}</a>}
            </div>
        </div>
    </article>;
}

function RegistrationPhoneVerificationDialog({ user, code, error, message, loading, onCodeChange, onVerify, onResend, onClose }: {
    user: User;
    code: string;
    error: string;
    message: string;
    loading: boolean;
    onCodeChange: (code: string) => void;
    onVerify: (event: React.FormEvent<HTMLFormElement>) => void;
    onResend: () => void;
    onClose: () => void;
}) {
    return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
        <section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="phone-verification-title">
            <button className="modal-close" type="button" aria-label="Close phone verification" onClick={onClose}>×</button>
            <p className="eyebrow">Account security</p>
            <h2 id="phone-verification-title">Verify your phone number</h2>
            <p>Enter the six-digit code sent to {user.phone_number}. Codes expire after 10 minutes.</p>
            <form noValidate onSubmit={onVerify}>
                <label>Verification code<input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => onCodeChange(event.target.value.replace(/\D/g, '').slice(0, 6))} required /></label>
                {error && <p className="error" role="alert">{error}</p>}
                {message && <p role="status">{message}</p>}
                <button type="submit" disabled={loading || code.length !== 6}>{loading ? 'Checking...' : 'Verify phone'}</button>
            </form>
            <div className="buyer-account-settings-actions">
                <button type="button" disabled={loading} onClick={onResend}>{loading ? 'Sending...' : 'Resend code'}</button>
                <button type="button" onClick={onClose}>Do this later</button>
            </div>
        </section>
    </div>;
}

function FarmgateAuthVisual({ onBack }: { onBack: () => void }) {
    return <aside className="farmgate-login-visual">
        <header className="farmgate-login-mobile-header">
            <button type="button" aria-label="Back to marketplace" onClick={onBack}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /><path d="M9 12h11" /></svg>
            </button>
            <svg className="farmgate-login-mobile-leaf" aria-hidden="true" viewBox="0 0 32 32" fill="none"><path d="M25.8 4.7C14 4.8 6.4 9.2 5.1 17.1c-.8 4.6 2 8.6 6.4 9.1C21 27.3 27.8 17.7 25.8 4.7Z" fill="currentColor" /><path d="M8 24c4.2-5.3 8.8-9.2 14.2-12.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
            <span className="brand-wordmark">FARM<span>GATE</span></span>
        </header>
        <div className="farmgate-login-landscape" aria-hidden="true">
            <img className="farmgate-login-photo" src="/images/farmgate-cattle-pasture.jpg" alt="" />
        </div>
        <div className="farmgate-login-visual-copy">
            <p className="farmgate-login-kicker">Farmgate marketplace</p>
            <h2>From farm to your doorstep.</h2>
            <p>Connecting buyers, farmers, and local livestock communities.</p>
        </div>
    </aside>;
}

function FarmgateApp({ initialAuthView = 'credentials', legalPage, openLoginPage = false }: { initialAuthView?: 'credentials' | 'forgot'; legalPage: FarmgateLegalPage | null; openLoginPage?: boolean }) {
    const passwordPolicy = usePasswordPolicy();
    const googleSellerCompletion = new URLSearchParams(window.location.search).get('complete_seller_account') === '1';
    const [user, setUser] = React.useState<User | null>(null);
    const userRef = React.useRef<User | null>(null);
    const [mode, setMode] = React.useState<'login' | 'register'>('login');
    const [authView, setAuthView] = React.useState<'credentials' | 'forgot'>(initialAuthView);
    const isLoginView = mode === 'login' && authView === 'credentials';
    const isRegistrationView = mode === 'register' && authView === 'credentials';
    const isBrandedAuthView = isLoginView || isRegistrationView;
    const [name, setName] = React.useState('');
    const [email, setEmail] = React.useState('');
    const [password, setPassword] = React.useState('');
    const [rememberMe, setRememberMe] = React.useState(false);
    const [passwordConfirmation, setPasswordConfirmation] = React.useState('');
    const [phoneNumber, setPhoneNumber] = React.useState('');
    const [phoneCode, setPhoneCode] = React.useState('');
    const [sellerRegistrationCode, setSellerRegistrationCode] = React.useState('');
    const [sellerRegistrationCodeSent, setSellerRegistrationCodeSent] = React.useState(false);
    const [sellerRegistrationVerificationToken, setSellerRegistrationVerificationToken] = React.useState('');
    const [sellerRegistrationPhoneError, setSellerRegistrationPhoneError] = React.useState('');
    const [sellerRegistrationPhoneMessage, setSellerRegistrationPhoneMessage] = React.useState('');
    const [sellerRegistrationPhoneLoading, setSellerRegistrationPhoneLoading] = React.useState(false);
    const [phoneVerificationPrompt, setPhoneVerificationPrompt] = React.useState(false);
    const [phoneFlowError, setPhoneFlowError] = React.useState('');
    const [phoneFlowMessage, setPhoneFlowMessage] = React.useState('');
    const [phoneFlowLoading, setPhoneFlowLoading] = React.useState(false);
    const [selectedLoginRole, setSelectedLoginRole] = React.useState<LoginRole>(requestedLoginRole);
    const [role, setRole] = React.useState<'BUYER' | 'SELLER'>('BUYER');
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState<string | null>(null);
    const [categories, setCategories] = React.useState<Category[]>([]);
    const [listings, setListings] = React.useState<Listing[]>([]);
    const [listingTotal, setListingTotal] = React.useState(0);
    const [showcasePromotions, setShowcasePromotions] = React.useState<Listing[]>([]);
    const [mobileFeatureTab, setMobileFeatureTab] = React.useState(0);
    const mobileFeatureTabRef = React.useRef(0);
    const promoFeatureTrackRef = React.useRef<HTMLDivElement>(null);
    const promoAutoScrollPauseUntilRef = React.useRef(0);
    React.useEffect(() => {
        const timer = window.setInterval(() => {
            const track = promoFeatureTrackRef.current;
            if (
                !track
                || !window.matchMedia('(max-width: 640px)').matches
                || window.matchMedia('(prefers-reduced-motion: reduce)').matches
                || document.visibilityState !== 'visible'
                || Date.now() < promoAutoScrollPauseUntilRef.current
                || track.matches(':hover')
                || track.contains(document.activeElement)
            ) return;

            const slideCount = track.querySelectorAll('.promo-main, .promo-side-card').length;
            if (track.clientWidth === 0 || slideCount < 2) return;
            const next = (mobileFeatureTabRef.current + 1) % slideCount;
            mobileFeatureTabRef.current = next;
            setMobileFeatureTab(next);
            track.scrollLeft = next * track.clientWidth;
        }, 7000);
        return () => window.clearInterval(timer);
    }, []);
    const [showcasePromotionsError, setShowcasePromotionsError] = React.useState('');
    const [showcasePromotionsLoading, setShowcasePromotionsLoading] = React.useState(true);
    const [search, setSearch] = React.useState('');
    const [aiSearchFilters, setAiSearchFilters] = React.useState<AiListingSearchFilters | null>(null);
    const [nearbyCoordinates, setNearbyCoordinates] = React.useState<{ latitude: number; longitude: number } | null>(null);
    const [nearbyError, setNearbyError] = React.useState('');
    const nearbyRequestId = React.useRef(0);
    const [aiSearchLoading, setAiSearchLoading] = React.useState(false);
    const [aiSearchResultsReady, setAiSearchResultsReady] = React.useState(false);
    const [aiSearchError, setAiSearchError] = React.useState('');
    const [categoryId, setCategoryId] = React.useState('');
    const [marketplaceLoading, setMarketplaceLoading] = React.useState(true);
    const [marketplaceLoadingMore, setMarketplaceLoadingMore] = React.useState(false);
    const [marketplaceError, setMarketplaceError] = React.useState('');
    const [marketplaceRetry, setMarketplaceRetry] = React.useState(0);
    const [listingPage, setListingPage] = React.useState(1);
    const [listingLastPage, setListingLastPage] = React.useState(1);
    const [authOpen, setAuthOpen] = React.useState(initialAuthView === 'forgot' || openLoginPage);
    const [authSubmitAttempt, setAuthSubmitAttempt] = React.useState(0);
    const [authSubmitting, setAuthSubmitting] = React.useState(false);
    const authSubmitInFlightRef = React.useRef(false);
    const authFormRef = React.useRef<HTMLFormElement>(null);
    const authValues = { name, email, password, passwordConfirmation, phoneNumber };
    const authValidation = useFormValidation(authValues, {
        rules: {
            name: (value) => mode === 'register' ? required(value, 'Name') : null,
            email: (value) => validateEmail(value),
            password: (value) => mode === 'register'
                ? validatePassword(value, { minimumLength: passwordPolicy.minimumLength })
                : required(value, 'Password'),
            passwordConfirmation: (value, values) => mode === 'register'
                ? validatePasswordConfirmation(value, values.password)
                : null,
            phoneNumber: (value) => mode === 'register' ? philippineMobileNumber(value) : null,
        },
        fieldNameMap: {
            password_confirmation: 'passwordConfirmation',
            phone_number: 'phoneNumber',
        },
        formRef: authFormRef,
        dependencies: { password: ['passwordConfirmation'] },
    });
    React.useEffect(() => {
        if (!openLoginPage) return;

        setMode('login');
        setAuthView('credentials');
        setAuthOpen(true);
        setAuthSubmitAttempt(0);
        setError(null);
        authValidation.resetValidation();
    }, [openLoginPage]);
    const [isPromotionsPage, setIsPromotionsPage] = React.useState(() => /^#promotions(?:\/|$)/.test(window.location.hash) || ['#calendar', '#events', '#special-deals'].includes(window.location.hash) || /^#calendar\/(?:event|promotion)\/\d+$/.test(window.location.hash));
    const [promotionsTab, setPromotionsTab] = React.useState<PromotionsTab>(() => promotionsTabFromHash(window.location.hash));
    const [buyerTab, setBuyerTab] = React.useState<BuyerTab>(() => buyerTabFromHash(window.location.hash));
    const [buyerProfileInitialSection, setBuyerProfileInitialSection] = React.useState<'profile' | 'addresses' | 'settings' | 'notification-settings' | 'orders'>('profile');
    const [buyerUnreadNotificationCount, setBuyerUnreadNotificationCount] = React.useState(0);
    const [buyerUnreadChatCount, setBuyerUnreadChatCount] = React.useState(0);
    const [productListingId, setProductListingId] = React.useState<number | null>(() => listingIdFromHash(window.location.hash));
    const [productBrowseListingId, setProductBrowseListingId] = React.useState<number | null>(() => browseListingIdFromHash(window.location.hash));
    const [browseContext, setBrowseContext] = React.useState<ListingBrowseContext>({ kind: 'marketplace' });
    const browseOriginRef = React.useRef<{ hash: string; scrollY: number } | null>(null);
    const browseReturnScrollRef = React.useRef<number | null>(null);
    const routeHashRef = React.useRef(window.location.hash);
    const [sellerShopId, setSellerShopId] = React.useState<number | null>(() => sellerShopIdFromHash(window.location.hash));
    const [orderDetailsId, setOrderDetailsId] = React.useState<number | null>(() => orderIdFromHash(window.location.hash));
    const [chatDetails, setChatDetails] = React.useState(() => chatDetailsFromHash(window.location.hash));
    const [cartOpen, setCartOpen] = React.useState(false);
    const [cartCount, setCartCount] = React.useState(0);
    const [checkoutOpen, setCheckoutOpen] = React.useState(false);
    const [checkoutBuyNow, setCheckoutBuyNow] = React.useState<{ listingId: number; quantity: number } | null>(null);
    const [marketplaceView, setMarketplaceView] = React.useState<MarketplaceView>(() => marketplaceViewFromHash(window.location.hash));
    const logoutInFlightRef = React.useRef(false);
    const reportError = React.useCallback((message: string) => {
        setError(message);
        showError(message);
    }, []);
    const refreshBuyerNavigationCounts = React.useCallback(async () => {
        if (user?.role !== 'BUYER') return;
        try {
            const response = await api.get<{ unread_count: number; unread_chat_count: number }>('/api/notifications');
            if (userRef.current?.id !== user.id) return;
            setBuyerUnreadNotificationCount(response.data.unread_count);
            setBuyerUnreadChatCount(response.data.unread_chat_count);
        } catch (requestError: any) {
            reportError(requestError.userMessage ?? 'Unread messages and notifications could not be loaded.');
        }
    }, [reportError, user?.id, user?.role]);
    const clearBuyerNotificationBadge = refreshBuyerNavigationCounts;

    React.useEffect(() => {
        const result = new URLSearchParams(window.location.search).get('oauth');
        if (!result) return;

        const messages: Record<string, string> = {
            unconfigured: 'Google sign-in is not configured yet.',
            failed: 'Google sign-in could not be completed. Please try again.',
            unverified: 'Google sign-in requires a verified email address.',
            'account-conflict': 'That Google account is linked to a different FARMGATE account.',
            'role-mismatch': 'This Google account is not registered for the selected account type.',
        };
        if (messages[result]) {
            setError(messages[result]);
            showError(messages[result]);
            setAuthOpen(true);
        }
        if (result === 'seller-completion') return;
        window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
    }, []);

    React.useEffect(() => {
        userRef.current = user;
    }, [user]);

    React.useEffect(() => {
        function syncPageFromHash() {
            const hash = window.location.hash;
            const previousHash = routeHashRef.current;
            if (farmgateLegalPageFromHash(hash)) {
                routeHashRef.current = hash;
                return;
            }
            const browseId = browseListingIdFromHash(hash);
            if (browseListingIdFromHash(previousHash) !== null && browseId === null && listingIdFromHash(hash) === null && browseOriginRef.current) {
                const originScrollY = browseOriginRef.current.scrollY;
                browseOriginRef.current = null;
                window.requestAnimationFrame(() => window.scrollTo({ top: originScrollY, behavior: 'auto' }));
            } else if (listingIdFromHash(previousHash) !== null && browseId !== null && browseReturnScrollRef.current !== null) {
                const browseScrollY = browseReturnScrollRef.current;
                browseReturnScrollRef.current = null;
                window.requestAnimationFrame(() => window.scrollTo({ top: browseScrollY, behavior: 'auto' }));
            }
            routeHashRef.current = hash;
            setIsPromotionsPage(/^#promotions(?:\/|$)/.test(hash) || ['#calendar', '#events', '#special-deals'].includes(hash) || /^#calendar\/(?:event|promotion)\/\d+$/.test(hash));
            setPromotionsTab(promotionsTabFromHash(hash));
            setBuyerTab(buyerTabFromHash(hash));
            setProductListingId(listingIdFromHash(hash));
            setProductBrowseListingId(browseId);
            setSellerShopId(sellerShopIdFromHash(hash));
            setOrderDetailsId(orderIdFromHash(hash));
            setChatDetails(chatDetailsFromHash(hash));
            setMarketplaceView(marketplaceViewFromHash(hash));
        }

        window.addEventListener('hashchange', syncPageFromHash);
        window.addEventListener('popstate', syncPageFromHash);
        return () => {
            window.removeEventListener('hashchange', syncPageFromHash);
            window.removeEventListener('popstate', syncPageFromHash);
        };
    }, []);

    React.useEffect(() => {
        function handleUnauthenticated() {
            if (logoutInFlightRef.current || !userRef.current) {
                return;
            }

            setUser(null);
            setAuthOpen(true);
            setLoading(false);
        }

        window.addEventListener('farmgate:unauthenticated', handleUnauthenticated);
        window.addEventListener('farmgate:session-expired', handleUnauthenticated);

        return () => {
            window.removeEventListener('farmgate:unauthenticated', handleUnauthenticated);
            window.removeEventListener('farmgate:session-expired', handleUnauthenticated);
        };
    }, []);

    React.useEffect(() => {
        if (!authOpen || user) {
            return;
        }

        function closeOnEscape(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setAuthOpen(false);
            }
        }

        document.addEventListener('keydown', closeOnEscape);
        document.body.style.overflow = 'hidden';

        return () => {
            document.removeEventListener('keydown', closeOnEscape);
            document.body.style.overflow = '';
        };
    }, [authOpen, user]);

    React.useEffect(() => {
        if (!phoneVerificationPrompt) return undefined;

        function closeOnEscape(event: KeyboardEvent) {
            if (event.key === 'Escape') setPhoneVerificationPrompt(false);
        }

        document.addEventListener('keydown', closeOnEscape);
        document.body.style.overflow = 'hidden';

        return () => {
            document.removeEventListener('keydown', closeOnEscape);
            document.body.style.overflow = '';
        };
    }, [phoneVerificationPrompt]);

    React.useEffect(() => {
        api.get<{ user: User }>('/api/auth/user', {
            headers: { 'X-Auth-Check': 'silent' },
        })
            .then((response) => setUser(response.data.user))
            .catch((requestError: any) => {
                if (requestError.response?.status !== 401) {
                    reportError(requestError.userMessage ?? 'We could not restore your session.');
                }
            })
            .finally(() => setLoading(false));
    }, []);

    React.useEffect(() => {
        if (user?.role !== 'BUYER') {
            setCartCount(0);
            return;
        }
        api.get<{ items: { quantity: number }[] }>('/api/cart')
            .then((response) => setCartCount(response.data.items.reduce((total, item) => total + item.quantity, 0)))
            .catch(() => setCartCount(0));
    }, [user]);

    React.useEffect(() => {
        setBuyerUnreadNotificationCount(0);
        setBuyerUnreadChatCount(0);
    }, [user?.id, user?.role]);

    React.useEffect(() => {
        if (user?.role !== 'BUYER'
            || buyerTab === 'notifications'
            || (buyerTab === 'chats' && chatDetails.conversationId !== null)) return undefined;
        const refresh = () => { void refreshBuyerNavigationCounts(); };
        refresh();
        window.addEventListener('focus', refresh);
        return () => window.removeEventListener('focus', refresh);
    }, [buyerTab, chatDetails.conversationId, refreshBuyerNavigationCounts, user?.id, user?.role]);

    React.useEffect(() => {
        api.get<{ categories: Category[] }>('/api/categories').then((response) => {
            setCategories(response.data.categories);
        }).catch(() => reportError('Categories could not be loaded.'));
    }, []);

    React.useEffect(() => {
        let active = true;
        api.get<{ data: Listing[] }>('/api/listings', { params: { promotions: 1, sort: 'newest', page: 1 } })
            .then((response) => {
                if (active) {
                    setShowcasePromotions(response.data.data);
                    setShowcasePromotionsError('');
                    setShowcasePromotionsLoading(false);
                }
            })
            .catch(() => {
                if (active) {
                    setShowcasePromotionsError('Promotions could not be loaded right now.');
                    setShowcasePromotionsLoading(false);
                }
            });
        return () => { active = false; };
    }, []);

    React.useEffect(() => {
        let active = true;
        if (isPromotionsPage || (productBrowseListingId !== null && browseContext.kind === 'fixed')) {
            setMarketplaceLoading(false);
            setMarketplaceLoadingMore(false);
            setAiSearchResultsReady(false);
            return () => { active = false; };
        }
        const timer = window.setTimeout(() => {
            if (listingPage === 1) {
                setMarketplaceLoading(true);
                setMarketplaceLoadingMore(false);
            } else {
                setMarketplaceLoadingMore(true);
            }
            setMarketplaceError('');
            let resultsLoaded = false;
            const searchQuery = aiSearchFilters
                ? aiSearchFilters.keywords?.trim() ?? ''
                : search.replace(/\bnear\s+me\b/gi, ' ').replace(/\s+/g, ' ').trim();
            const listingParams = {
                q: searchQuery || undefined,
                category_id: (aiSearchFilters?.category_id ?? categoryId) || undefined,
                sex: aiSearchFilters?.sex || undefined,
                min_age_months: aiSearchFilters?.min_age_months ?? undefined,
                max_age_months: aiSearchFilters?.max_age_months ?? undefined,
                min_price: aiSearchFilters?.min_price ?? undefined,
                max_price: aiSearchFilters?.max_price ?? undefined,
                min_estimated_weight_kg: aiSearchFilters?.min_estimated_weight_kg ?? undefined,
                max_estimated_weight_kg: aiSearchFilters?.max_estimated_weight_kg ?? undefined,
                min_quantity: aiSearchFilters?.min_quantity ?? undefined,
                max_quantity: aiSearchFilters?.max_quantity ?? undefined,
                quantity_unit: aiSearchFilters?.quantity_unit ?? undefined,
                quantity_intent: aiSearchFilters?.quantity_intent ?? undefined,
                pricing_type: aiSearchFilters?.pricing_type || undefined,
                page: listingPage,
                per_page: 20,
                sort: aiSearchFilters?.sort ?? (marketplaceView === 'top' ? 'popular' : 'newest'),
                promotions: marketplaceView === 'promotions' ? 1 : undefined,
            };
            const listingRequest = nearbyCoordinates
                ? api.post<{ data: Listing[]; last_page: number; total: number }>('/api/listings/nearby', {
                    ...listingParams,
                    near_lat: nearbyCoordinates.latitude,
                    near_lng: nearbyCoordinates.longitude,
                })
                : api.get<{ data: Listing[]; last_page: number; total: number }>('/api/listings', { params: listingParams });
            listingRequest.then((response) => {
                if (!active) return;
                setListings((current) => {
                    if (listingPage === 1) return response.data.data;
                    const existingIds = new Set(current.map((listing) => listing.id));
                    return [...current, ...response.data.data.filter((listing) => !existingIds.has(listing.id))];
                });
                setListingLastPage(response.data.last_page);
                setListingTotal(response.data.total);
                resultsLoaded = true;
            }).catch(() => {
                if (active) setMarketplaceError('Livestock listings could not be loaded. Check your connection and try again.');
            }).finally(() => {
                if (!active) return;
                if (listingPage === 1) setMarketplaceLoading(false);
                else setMarketplaceLoadingMore(false);
                setAiSearchResultsReady(Boolean(aiSearchFilters || nearbyCoordinates) && resultsLoaded);
            });
        }, search ? 200 : 0);

        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [aiSearchFilters, browseContext.kind, categoryId, isPromotionsPage, listingPage, marketplaceRetry, marketplaceView, nearbyCoordinates, productBrowseListingId, search]);

    React.useEffect(() => {
        if (categories.length && !categoryId) {
            setCategoryId('');
        }
    }, [categories, categoryId]);

    async function runAiListingSearch(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const query = search.trim();
        if (query.length < 3 || aiSearchLoading) return;

        const requestId = ++nearbyRequestId.current;
        const nearMeRequested = /\bnear\s+me\b/i.test(query);
        const interpretedQuery = query.replace(/\bnear\s+me\b/gi, ' ').replace(/\s+/g, ' ').trim();
        setAiSearchLoading(true);
        setAiSearchResultsReady(false);
        setAiSearchError('');
        setNearbyError('');
        let coordinates: { latitude: number; longitude: number } | null = null;
        let locationError = '';
        let interpretedFilters: AiListingSearchFilters | null = null;
        let searchError = '';
        try {
            if (nearMeRequested) {
                try {
                    coordinates = await requestBuyerCoordinates(
                        typeof navigator !== 'undefined' ? navigator.geolocation : undefined,
                    );
                } catch (requestError) {
                    locationError = requestError instanceof Error
                        ? requestError.message
                        : 'Your location could not be determined. Search by barangay or municipality instead.';
                }
            }

            if (interpretedQuery.length >= 3) {
                try {
                    const response = await api.post<{ filters: AiListingSearchFilters }>('/api/listings/ai-search', { query: interpretedQuery });
                    interpretedFilters = response.data.filters;
                } catch (requestError: any) {
                    const status = requestError.response?.status;
                    const responseMessage = requestError.response?.data?.message;
                    const fallbackMessage = status === 429
                        ? 'AI search is busy right now. Showing regular matches from your search words instead.'
                        : status >= 500
                            ? 'AI search is temporarily unavailable. Showing regular matches from your search words instead.'
                            : requestError.response
                                ? "AI search couldn't process this request. Showing regular matches from your search words instead."
                                : 'Could not connect to AI search. Showing regular matches from your search words instead.';
                    searchError = typeof responseMessage === 'string' && responseMessage.trim()
                        ? responseMessage
                        : fallbackMessage;
                }
            }

            if (requestId !== nearbyRequestId.current) return;
            setAiSearchFilters(interpretedFilters);
            setCategoryId(interpretedFilters?.category_id ? String(interpretedFilters.category_id) : '');
            setNearbyCoordinates(coordinates);
            setNearbyError(locationError);
            setAiSearchError(searchError);
            setListingPage(1);
        } finally {
            if (requestId === nearbyRequestId.current) setAiSearchLoading(false);
        }
    }

    function clearMarketplaceSearch() {
        nearbyRequestId.current += 1;
        setAiSearchLoading(false);
        setSearch('');
        setCategoryId('');
        setAiSearchFilters(null);
        setNearbyCoordinates(null);
        setNearbyError('');
        setAiSearchResultsReady(false);
        setAiSearchError('');
        setListingPage(1);
    }

    function chooseMarketplaceCategory(nextCategoryId: string) {
        if (aiSearchFilters) setSearch('');
        setAiSearchFilters(null);
        setAiSearchResultsReady(false);
        setCategoryId(nextCategoryId);
        setAiSearchError('');
        setListingPage(1);
    }

    function updateAiSearchFilter<K extends keyof AiListingSearchFilters>(
        key: K,
        value: AiListingSearchFilters[K],
    ) {
        setAiSearchFilters((current) => current ? { ...current, [key]: value } : current);
        setAiSearchResultsReady(false);
        setListingPage(1);
    }

    const aiSearchDescription = aiSearchFilters
        ? [
            aiSearchFilters.keywords,
            categories.find((category) => category.id === aiSearchFilters.category_id)?.name,
            aiSearchFilters.sex ? `${aiSearchFilters.sex} livestock` : null,
            aiSearchFilters.min_age_months !== null || aiSearchFilters.max_age_months !== null
                ? `${aiSearchFilters.min_age_months ?? 0}–${aiSearchFilters.max_age_months ?? 'any'} months old`
                : null,
            aiSearchFilters.min_price !== null && aiSearchFilters.max_price !== null
                ? `${pesoPrice.format(aiSearchFilters.min_price)}–${pesoPrice.format(aiSearchFilters.max_price)}`
                : aiSearchFilters.min_price !== null
                    ? `at least ${pesoPrice.format(aiSearchFilters.min_price)}`
                    : aiSearchFilters.max_price !== null
                        ? `up to ${pesoPrice.format(aiSearchFilters.max_price)}`
                : null,
            aiSearchFilters.min_estimated_weight_kg !== null
                ? `${aiSearchFilters.min_estimated_weight_kg}–${aiSearchFilters.max_estimated_weight_kg ?? 'any'} kg estimated weight per animal`
                : null,
            aiSearchFilters.min_quantity !== null
                ? `${aiSearchFilters.quantity_intent === 'ORDER' ? 'requested' : 'available'} ${aiSearchFilters.min_quantity}–${aiSearchFilters.max_quantity ?? 'any'} ${aiSearchFilters.quantity_unit === 'HEAD' ? 'head' : 'kg'}`
                : null,
            aiSearchFilters.pricing_type === 'PER_HEAD' ? 'priced per head' : aiSearchFilters.pricing_type === 'PER_KILO' ? 'priced per kilo' : null,
        ].filter(Boolean).join(' · ') || 'all available livestock'
        : '';

    async function submit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (authSubmitInFlightRef.current || loading) return;
        setError(null);
        setAuthSubmitAttempt((attempt) => attempt + 1);
        const validation = authValidation.validateForm();
        if (!validation.isValid) return;

        if (mode === 'register' && role === 'SELLER' && !sellerRegistrationVerificationToken) {
            setSellerRegistrationPhoneError('Verify your phone number before creating a seller account.');
            return;
        }
        const submittedValues = { ...authValues };
        authSubmitInFlightRef.current = true;
        if (mode === 'login') setAuthSubmitting(true);
        setLoading(true);

        try {
            await initializeCsrf();
            const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
            const payload = mode === 'login'
                ? { email, password, remember: rememberMe, workspace: selectedLoginRole.toUpperCase() }
                : {
                    name,
                    email,
                    password,
                    password_confirmation: passwordConfirmation,
                    role,
                    phone_number: phoneNumber,
                    ...(role === 'SELLER' ? { phone_verification_token: sellerRegistrationVerificationToken } : {}),
                };
            const response = await api.post<{ user: User }>(endpoint, payload);
            setUser(response.data.user);
            if (mode === 'register') {
                if (role === 'SELLER') {
                    setAuthOpen(false);
                    setSellerRegistrationCode('');
                    setSellerRegistrationVerificationToken('');
                    showSuccess('Seller account created. Welcome to FARMGATE.');
                    return;
                }
                setPhoneVerificationPrompt(true);
                setPhoneCode('');
                setPhoneFlowError('');
                setPhoneFlowMessage('');
                try {
                    const sendResponse = await api.post<{ message: string; user: User }>('/api/profile/phone/send', { phone_number: response.data.user.phone_number });
                    setUser(sendResponse.data.user);
                    setPhoneFlowMessage(sendResponse.data.message);
                } catch (sendError: any) {
                    setPhoneFlowError(sendError.userMessage ?? sendError.response?.data?.message ?? 'Your account was created, but the code could not be sent. You can try again here or in Account Settings.');
                }
                setAuthOpen(false);
            } else {
                setAuthOpen(false);
                showSuccess('Signed in successfully.');
            }
        } catch (requestError: any) {
            const responseStatus = requestError.response?.status;
            const responseMessage = requestError.response?.data?.message;
            const loginMessage = [responseMessage, requestError.userMessage]
                .filter((message): message is string => typeof message === 'string')
                .join(' ')
                .toLowerCase();
            const loginErrorMessage = !requestError.response
                ? "We couldn't connect to Farmgate. Please check your connection and try again."
                : responseStatus === 429
                    ? 'Too many sign-in attempts. Please wait a moment and try again.'
                    : /email.{0,40}(not verified|unverified|verification)|(?:verify|verification).{0,40}email/.test(loginMessage)
                        ? 'Please verify your email before signing in. Check your inbox for the verification link.'
                        : /phone|mobile.{0,40}verif/.test(loginMessage)
                            ? 'Please verify your mobile number before signing in.'
                            : /selected workspace|does not have access/.test(loginMessage)
                                ? 'Your credentials are valid, but this account is not registered for the selected workspace. Choose the correct role or use its account.'
                        : /suspend|deactivat|account.{0,20}disabled/.test(loginMessage)
                            ? 'This account cannot sign in right now. Please contact Farmgate support.'
                            : responseStatus === 401 || responseStatus === 422
                                ? 'Incorrect email or password. Please try again.'
                                : responseStatus === 419
                                    ? 'Your session has expired. Refresh the page and try again.'
                                    : responseStatus !== undefined && responseStatus >= 500
                                        ? 'Farmgate is temporarily unavailable. Please try again in a moment.'
                                        : "We couldn't sign you in. Please try again.";
            const errorMessage = mode === 'login'
                ? loginErrorMessage
                : responseMessage ?? requestError.userMessage ?? 'We could not complete that request.';
            if (
                mode === 'register'
                && role === 'SELLER'
                && (errorMessage.includes('Verify your phone number') || errorMessage.includes('Phone verification has expired'))
            ) {
                setSellerRegistrationCode('');
                setSellerRegistrationCodeSent(true);
                setSellerRegistrationVerificationToken('');
                setSellerRegistrationPhoneError(errorMessage);
            }
            const appliedErrors = authValidation.applyBackendErrors(
                requestError.response?.data?.errors,
                submittedValues,
                errorMessage,
            );
            if (appliedErrors.mappedFields.length > 0) {
                setError(null);
            } else {
                setError(appliedErrors.formMessage ?? errorMessage);
                reportError(appliedErrors.formMessage ?? errorMessage);
            }
        } finally {
            authSubmitInFlightRef.current = false;
            setAuthSubmitting(false);
            setLoading(false);
        }
    }

    function changeAuthMode(nextMode: 'login' | 'register') {
        setMode(nextMode);
        setAuthView('credentials');
        setAuthSubmitAttempt(0);
        setError(null);
        authValidation.resetValidation();
    }

    function registerForSelectedRole() {
        if (selectedLoginRole === 'rider') {
            window.location.assign('/rider/register');
            return;
        }

        setRole(selectedLoginRole === 'seller' ? 'SELLER' : 'BUYER');
        changeAuthMode('register');
    }

    function changeAuthView(nextView: 'credentials' | 'forgot') {
        setAuthView(nextView);
        setAuthSubmitAttempt(0);
        setError(null);
        authValidation.resetValidation();
    }

    function updateSellerRegistrationPhoneNumber(value: string) {
        authValidation.markFieldChanged('phoneNumber');
        setPhoneNumber(value);
        setError(null);
        setSellerRegistrationCode('');
        setSellerRegistrationCodeSent(false);
        setSellerRegistrationVerificationToken('');
        setSellerRegistrationPhoneError('');
        setSellerRegistrationPhoneMessage('');
    }

    async function sendSellerRegistrationPhoneCode() {
        const normalizedPhoneNumber = phoneNumber.replace(/[\s().-]/g, '');
        if (!/^(09\d{9}|\+639\d{9})$/.test(normalizedPhoneNumber)) {
            setSellerRegistrationPhoneError('Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).');
            setSellerRegistrationPhoneMessage('');
            return;
        }

        setSellerRegistrationPhoneLoading(true);
        setSellerRegistrationPhoneError('');
        setSellerRegistrationPhoneMessage('');
        try {
            await initializeCsrf();
            const response = await api.post<{ message: string }>('/api/auth/seller-registration/phone/send', { phone_number: phoneNumber });
            setSellerRegistrationCode('');
            setSellerRegistrationCodeSent(true);
            setSellerRegistrationVerificationToken('');
            setSellerRegistrationPhoneMessage(response.data.message);
        } catch (requestError: any) {
            const errorMessage = requestError.response?.data?.message ?? requestError.userMessage ?? 'The verification code could not be sent.';
            if (requestError.response?.status === 503) {
                setSellerRegistrationCode('');
                setSellerRegistrationCodeSent(false);
            }
            setSellerRegistrationPhoneError(errorMessage);
        } finally {
            setSellerRegistrationPhoneLoading(false);
        }
    }

    async function verifySellerRegistrationPhoneCode() {
        if (sellerRegistrationCode.length !== 6) {
            setSellerRegistrationPhoneError('Enter the six-digit verification code.');
            return;
        }

        setSellerRegistrationPhoneLoading(true);
        setSellerRegistrationPhoneError('');
        setSellerRegistrationPhoneMessage('');
        try {
            await initializeCsrf();
            const response = await api.post<{ message: string; phone_verification_token: string }>('/api/auth/seller-registration/phone/verify', {
                phone_number: phoneNumber,
                code: sellerRegistrationCode,
            });
            setSellerRegistrationVerificationToken(response.data.phone_verification_token);
            setSellerRegistrationPhoneMessage(response.data.message);
        } catch (requestError: any) {
            setSellerRegistrationPhoneError(requestError.response?.data?.message ?? requestError.userMessage ?? 'The verification code could not be confirmed.');
        } finally {
            setSellerRegistrationPhoneLoading(false);
        }
    }

    async function resendRegistrationPhoneCode() {
        if (!user?.phone_number) return;
        setPhoneFlowLoading(true);
        setPhoneFlowError('');
        setPhoneFlowMessage('');
        try {
            const response = await api.post<{ message: string; user: User }>('/api/profile/phone/send', { phone_number: user.phone_number });
            setUser(response.data.user);
            setPhoneFlowMessage(response.data.message);
        } catch (requestError: any) {
            setPhoneFlowError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The verification code could not be sent.');
        } finally {
            setPhoneFlowLoading(false);
        }
    }

    async function verifyRegistrationPhone(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setPhoneFlowLoading(true);
        setPhoneFlowError('');
        setPhoneFlowMessage('');
        try {
            const response = await api.post<{ message: string; user: User }>('/api/profile/phone/verify', { code: phoneCode });
            setUser(response.data.user);
            setPhoneVerificationPrompt(false);
            setPhoneCode('');
            showSuccess('Your phone number is verified.');
        } catch (requestError: any) {
            setPhoneFlowError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The verification code could not be confirmed.');
        } finally {
            setPhoneFlowLoading(false);
        }
    }

    function clearClientSession() {
        ['laravel_session', 'farmgate-session', 'XSRF-TOKEN'].forEach((name) => {
            document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
        });
    }

    async function logout() {
        if (logoutInFlightRef.current) {
            return;
        }

        const confirmed = await confirmAction({ title: 'Log out?', text: 'You will need to sign in again to access your account.', confirmText: 'Log out', danger: true });
        if (!confirmed) return;

        logoutInFlightRef.current = true;
        let loggedOut = false;

        try {
            await api.post('/api/auth/logout');
            loggedOut = true;
        } catch (requestError: any) {
            const status = requestError.response?.status;
            if (status !== 401 && status !== 419) {
                reportError(requestError.userMessage ?? 'We could not log you out.');
            }
        } finally {
            clearClientSession();
            setUser(null);
            setAuthOpen(false);
            logoutInFlightRef.current = false;
            if (loggedOut) showSuccess('You have been logged out.');
        }
    }

    async function switchAccount(targetRole: 'BUYER' | 'SELLER' | 'RIDER') {
        if (logoutInFlightRef.current) return;

        logoutInFlightRef.current = true;
        try {
            await api.delete('/api/notifications/push-subscriptions', { data: { all: true } });
            await api.post('/api/auth/logout');
            clearClientSession();

            const target = new URL('/', window.location.origin);
            target.searchParams.set('login_role', targetRole.toLowerCase());
            target.hash = 'login';
            window.location.assign(target.href);
        } finally {
            logoutInFlightRef.current = false;
        }
    }

    function navigateMarketplace(view: MarketplaceView) {
        setSearch('');
        setCategoryId('');
        setListingPage(1);
        setIsPromotionsPage(view === 'promotions');
        setPromotionsTab('all');
        setBuyerTab('home');
        setProductListingId(null);
        setProductBrowseListingId(null);
        setBrowseContext({ kind: 'marketplace' });
        setSellerShopId(null);
        setOrderDetailsId(null);
        setMarketplaceView(view);
        const route = {
            all: '#marketplace',
            top: '#top-products',
            newest: '#new-products',
            promotions: '#promotions',
        }[view];
        window.history.pushState({}, '', route);
        routeHashRef.current = route;
        browseOriginRef.current = null;
        browseReturnScrollRef.current = null;
        if (view === 'promotions') {
            setBuyerTab(user?.role === 'BUYER' ? 'promotions' : 'home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
            window.requestAnimationFrame(() => document.getElementById('marketplace')?.scrollIntoView({ behavior: 'smooth' }));
        }
    }

    function openMarketplace(event: React.MouseEvent<HTMLAnchorElement>) {
        event.preventDefault();
        navigateMarketplace('all');
    }

    function openMarketplaceView(event: React.MouseEvent<HTMLAnchorElement>, view: MarketplaceView) {
        event.preventDefault();
        navigateMarketplace(view);
    }

    function openCategories(event: React.MouseEvent<HTMLAnchorElement>) {
        event.preventDefault();
        navigateMarketplace('all');
        window.requestAnimationFrame(() => document.querySelector('.category-nav')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    }

    function navigateBuyerTab(tab: BuyerTab, profileSection: 'profile' | 'addresses' | 'settings' | 'notification-settings' = 'profile') {
        if (tab === 'promotions') {
            navigatePromotions('all');
            return;
        }
        setBuyerProfileInitialSection(tab === 'profile' ? profileSection : 'profile');
        setBuyerTab(tab);
        setProductListingId(null);
        setProductBrowseListingId(null);
        setSellerShopId(null);
        setOrderDetailsId(null);
        setChatDetails({ conversationId: null, orderId: null });
        setIsPromotionsPage(false);
        const route = `#${tab === 'home' ? 'marketplace' : tab}`;
        window.history.pushState({}, '', route);
        routeHashRef.current = route;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    const marketplaceDelivery = useListingDeliveryEstimates({
        listingIds: listings.map((listing) => listing.id),
        enabled: user?.role === 'BUYER'
            && buyerTab === 'home'
            && productListingId === null
            && productBrowseListingId === null
            && sellerShopId === null
            && orderDetailsId === null
            && !isPromotionsPage,
    });

    function navigateCalendarEvent(eventId: number) {
        setBuyerTab('promotions');
        setProductListingId(null);
        setProductBrowseListingId(null);
        setSellerShopId(null);
        setOrderDetailsId(null);
        setIsPromotionsPage(true);
        setPromotionsTab('events');
        setMarketplaceView('promotions');
        const route = `#calendar/event/${eventId}`;
        window.history.pushState({}, '', route);
        routeHashRef.current = route;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function navigatePromotionDetail(promotionId: number) {
        setBuyerTab('promotions');
        setProductListingId(null);
        setProductBrowseListingId(null);
        setSellerShopId(null);
        setOrderDetailsId(null);
        setChatDetails({ conversationId: null, orderId: null });
        setIsPromotionsPage(true);
        setPromotionsTab('all');
        setMarketplaceView('promotions');
        const route = `#promotions/all/promotion/${promotionId}`;
        window.history.pushState({}, '', route);
        routeHashRef.current = route;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function navigatePromotions(tab: PromotionsTab) {
        setIsPromotionsPage(true);
        setPromotionsTab(tab);
        setMarketplaceView('promotions');
        setProductListingId(null);
        setProductBrowseListingId(null);
        setSellerShopId(null);
        setOrderDetailsId(null);
        setBuyerTab(user?.role === 'BUYER' ? 'promotions' : 'home');
        const route = tab === 'all' ? '#promotions' : `#promotions/${tab}`;
        window.history.pushState({}, '', route);
        routeHashRef.current = route;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function navigateBuyerChat(conversationId: number) {
        setBuyerTab('chats');
        setProductListingId(null);
        setProductBrowseListingId(null);
        setSellerShopId(null);
        setOrderDetailsId(null);
        setChatDetails({ conversationId, orderId: null });
        setIsPromotionsPage(false);
        const route = `#chats/${conversationId}`;
        window.history.pushState({}, '', route);
        routeHashRef.current = route;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function navigateListingDetails(listingId: number) {
        if (productBrowseListingId !== null) browseReturnScrollRef.current = window.scrollY;
        else browseReturnScrollRef.current = null;
        setProductListingId(listingId);
        setProductBrowseListingId(null);
        setSellerShopId(null);
        setOrderDetailsId(null);
        setIsPromotionsPage(false);
        setBuyerTab('home');
        const route = `#listing/${listingId}`;
        window.history.pushState({}, '', route);
        routeHashRef.current = route;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function navigateListingBrowse(listingId: number, context: ListingBrowseContext = { kind: 'marketplace' }) {
        if (productBrowseListingId === null) browseOriginRef.current = { hash: window.location.hash || '#marketplace', scrollY: window.scrollY };
        browseReturnScrollRef.current = null;
        setBrowseContext(context);
        setProductBrowseListingId(listingId);
        setProductListingId(null);
        setSellerShopId(null);
        setOrderDetailsId(null);
        setIsPromotionsPage(false);
        setBuyerTab('home');
        setChatDetails({ conversationId: null, orderId: null });
        const route = `#browse-listing/${listingId}`;
        window.history.pushState({}, '', route);
        routeHashRef.current = route;
        window.scrollTo({ top: 0, behavior: 'auto' });
    }

    function navigateMarketplaceListing(listingId: number) {
        navigateListingBrowse(listingId, { kind: 'marketplace' });
    }

    function navigateContextListing(listingId: number, contextListings?: Listing[]) {
        navigateListingBrowse(listingId, contextListings
            ? { kind: 'fixed', listings: contextListings }
            : { kind: 'marketplace' });
    }

    function leaveProductBrowse() {
        if (browseOriginRef.current) {
            window.history.back();
            return;
        }
        navigateMarketplace('all');
    }

    function backFromProductDetails() {
        if (browseReturnScrollRef.current !== null) {
            window.history.back();
            return;
        }
        navigateMarketplace('all');
    }

    function startListingChat(listing: Listing) {
        try {
            window.sessionStorage.setItem('farmgate.chat_listing_context', JSON.stringify({
                listing_id: listing.id,
                recipient_id: listing.seller.id,
            }));
        } catch {
            reportError('The seller chat could not be opened in this browser.');
            return;
        }
        navigateBuyerTab('chats');
        if (user?.role !== 'BUYER') setAuthOpen(true);
    }

    function navigateSellerShop(sellerId: number) {
        setSellerShopId(sellerId);
        setProductListingId(null);
        setProductBrowseListingId(null);
        setOrderDetailsId(null);
        setIsPromotionsPage(false);
        setBuyerTab('home');
        const route = `#shop/${sellerId}`;
        window.history.pushState({}, '', route);
        routeHashRef.current = route;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async function messageSellerFromShop(sellerId: number) {
        if (user?.role !== 'BUYER') {
            setAuthOpen(true);
            return;
        }
        try {
            const response = await api.post<{ conversation: { id: number } }>('/api/chat/direct-conversations', { recipient_id: sellerId });
            navigateBuyerChat(response.data.conversation.id);
        } catch (requestError: any) {
            reportError(requestError.userMessage ?? requestError.response?.data?.message ?? 'A chat with the seller could not be opened.');
        }
    }

    function navigateOrderDetails(orderId: number) {
        setBuyerTab('profile');
        setProductListingId(null);
        setSellerShopId(null);
        setOrderDetailsId(orderId);
        setIsPromotionsPage(false);
        window.history.pushState({}, '', `#order/${orderId}`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function navigateOrderList() {
        setOrderDetailsId(null);
        setBuyerTab('profile');
        setBuyerProfileInitialSection('orders');
        window.history.pushState({}, '', '#profile');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function navigateOrderChat(conversationId: number, orderId: number) {
        setBuyerTab('chats');
        setProductListingId(null);
        setOrderDetailsId(null);
        setChatDetails({ conversationId, orderId });
        setIsPromotionsPage(false);
        window.history.pushState({}, '', `#chats/${conversationId}/order/${orderId}`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async function startOrderChat(sellerId: number, orderId: number) {
        try {
            const response = await api.post<{ conversation: { id: number } }>('/api/chat/direct-conversations', { recipient_id: sellerId });
            navigateOrderChat(response.data.conversation.id, orderId);
        } catch (requestError: any) {
            reportError(requestError.userMessage ?? requestError.response?.data?.message ?? 'A chat with the seller could not be opened.');
        }
    }

    async function addListingToCart(listingId: number, quantity: number): Promise<boolean> {
        if (user?.role !== 'BUYER') {
            setAuthOpen(true);
            return false;
        }
        const response = await api.post<{ cart: { items: { quantity: number }[] } }>('/api/cart/items', { listing_id: listingId, quantity });
        setCartCount(response.data.cart.items.reduce((total, item) => total + item.quantity, 0));
        showSuccess('Added to cart.');
        return true;
    }

    async function buyListingNow(listingId: number, quantity: number): Promise<string | null> {
        if (user?.role !== 'BUYER') {
            setAuthOpen(true);
            return null;
        }
        setCheckoutBuyNow({ listingId, quantity });
        setCartOpen(false);
        setCheckoutOpen(true);
        return null;
    }

    const mainPromoPhoto = { url: '/images/farmgate-cattle-field.jpg', alt: 'Cattle standing in a green pasture' };
    const newListingsPhoto = { url: '/images/farmgate-cattle-pasture.jpg', alt: 'Cattle grazing in a sunny pasture' };
    function pausePromoAutoScroll() {
        promoAutoScrollPauseUntilRef.current = Date.now() + 5000;
    }

    function selectMobileFeature(index: number) {
        pausePromoAutoScroll();
        mobileFeatureTabRef.current = index;
        setMobileFeatureTab(index);
        promoFeatureTrackRef.current?.scrollTo({ left: index * promoFeatureTrackRef.current.clientWidth, behavior: 'smooth' });
    }

    function syncMobileFeature(event: React.UIEvent<HTMLDivElement>) {
        const { scrollLeft, clientWidth } = event.currentTarget;
        if (clientWidth > 0) {
            const index = Math.min(2, Math.max(0, Math.round(scrollLeft / clientWidth)));
            mobileFeatureTabRef.current = index;
            setMobileFeatureTab(index);
        }
    }

    const isMarketplaceHome = !isPromotionsPage
        && productListingId === null
        && productBrowseListingId === null
        && sellerShopId === null
        && orderDetailsId === null
        && (user?.role !== 'BUYER' || buyerTab === 'home');
    const isPublicLanding = !user && isMarketplaceHome && buyerTab !== 'chats';
    const installPrompt = useInstallFarmgatePrompt(isPublicLanding);
    const showMobileMarketplaceNavigation = (user?.role === 'BUYER' || !user) && productBrowseListingId === null;
    if (window.location.pathname === '/rider/register') {
        return <RiderRegistrationPage initialUser={user ?? undefined} onError={reportError} onLogout={logout} onSwitchAccount={switchAccount} />;
    }

    if (googleSellerCompletion && !user) {
        return <main className="app-shell seller-google-completion-page">
            <div className="farmgate-login-grid">
                <FarmgateAuthVisual onBack={() => window.location.assign('/?login_role=seller#login')} />
                <section className="farmgate-login-panel farmgate-registration-panel" aria-label="Complete seller account">
                    <FarmgateBrand />
                    <SellerAccountForm
                        mode="google"
                        onSuccess={(registeredUser) => {
                            window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
                            setUser(registeredUser);
                            showSuccess('Seller account completed. Welcome to FARMGATE.');
                        }}
                    />
                </section>
            </div>
            <FarmgatePageBottomLegal />
        </main>;
    }

    if (user?.role === 'RIDER' && !user.rider_profile?.is_verified) {
        return <RiderRegistrationPage initialUser={user} onError={reportError} onLogout={logout} onSwitchAccount={switchAccount} />;
    }

    if (loading && !user && !legalPage) {
        return <main className="app-shell"><div className="loading-state"><span className="loading-mark" />Loading FARMGATE...</div></main>;
    }

    if (user?.role === 'ADMIN') {
        return <React.Suspense fallback={<WorkspaceLoading workspace="administrator workspace" />}>
            <AdminWorkspace userId={user.id ?? 0} userName={user.name} profilePhotoUrl={user.profile_photo_url} onError={reportError} onLogout={logout} legalPage={legalPage} />
        </React.Suspense>;
    }

    if (user?.role === 'SELLER') {
        return <>
            <React.Suspense fallback={<WorkspaceLoading workspace="seller workspace" />}>
                <SellerWorkspace categories={categories} error={error} user={user} onError={reportError} onUserUpdated={setUser} onLogout={logout} onSwitchAccount={switchAccount} legalPage={legalPage} />
            </React.Suspense>
            {phoneVerificationPrompt && <RegistrationPhoneVerificationDialog user={user} code={phoneCode} error={phoneFlowError} message={phoneFlowMessage} loading={phoneFlowLoading} onCodeChange={setPhoneCode} onVerify={verifyRegistrationPhone} onResend={() => void resendRegistrationPhoneCode()} onClose={() => setPhoneVerificationPrompt(false)} />}
        </>;
    }

    if (user?.role === 'RIDER') {
        return <>
            <React.Suspense fallback={<WorkspaceLoading workspace="rider workspace" />}>
                <RiderDashboard user={user} onUserUpdated={setUser} onError={reportError} onLogout={logout} onSwitchAccount={switchAccount} legalPage={legalPage} />
            </React.Suspense>
            {phoneVerificationPrompt && <RegistrationPhoneVerificationDialog user={user} code={phoneCode} error={phoneFlowError} message={phoneFlowMessage} loading={phoneFlowLoading} onCodeChange={setPhoneCode} onVerify={verifyRegistrationPhone} onResend={() => void resendRegistrationPhoneCode()} onClose={() => setPhoneVerificationPrompt(false)} />}
        </>;
    }

    return (
        <main className={`app-shell${user?.role === 'BUYER' ? ' buyer-app-shell' : ''}${isMarketplaceHome || productListingId !== null || productBrowseListingId !== null || isPromotionsPage ? ' marketplace-app-shell' : ''}${productBrowseListingId !== null ? ' product-browse-active' : ''}${showMobileMarketplaceNavigation ? ' has-mobile-marketplace-nav' : ''}`}>
            <header className="site-header">
                <a className="brand" href="/" aria-label="Farmgate home"><svg aria-hidden="true" viewBox="0 0 32 32" fill="none"><path d="M25.8 4.7C14 4.8 6.4 9.2 5.1 17.1c-.8 4.6 2 8.6 6.4 9.1C21 27.3 27.8 17.7 25.8 4.7Z" fill="currentColor"/><path d="M8 24c4.2-5.3 8.8-9.2 14.2-12.1" stroke="#f5f3ec" strokeWidth="1.5" strokeLinecap="round"/></svg><span className="brand-wordmark">FARM<span>GATE</span></span></a>
                <div className="header-actions">
                    <div className="header-meta" aria-label="Location: Bongabong, Oriental Mindoro">
                        <svg className="header-location-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
                        <span className="header-location-copy">Bongabong, Oriental Mindoro</span>
                        <svg className="header-location-chevron" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m4 6 4 4 4-4" /></svg>
                        {user && <><span className="header-divider" /><span className="header-role">{user.role}</span></>}
                    </div>
                    <div className="header-actions-controls">
                        {user?.role === 'BUYER' && <button className="buyer-cart-toggle" type="button" aria-label={`Open shopping cart${cartCount ? ` with ${cartCount} units of livestock` : ''}`} onClick={() => setCartOpen(true)}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1" /><circle cx="19" cy="21" r="1" /><path d="M1 2h3l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L22 7H5" /></svg>{cartCount > 0 && <b>{cartCount}</b>}</button>}
                        {user?.role === 'BUYER' && <button className={`mobile-notification-toggle${buyerTab === 'notifications' ? ' active' : ''}`} type="button" aria-current={buyerTab === 'notifications' ? 'page' : undefined} aria-label={buyerUnreadNotificationCount > 0 ? `Open notifications, ${navigationBadgeLabel(buyerUnreadNotificationCount, 'unread notification', 'unread notifications')}` : 'Open notifications'} onClick={() => navigateBuyerTab('notifications')}><BuyerNavigationIcon name="notifications" /><NavigationBadge count={buyerUnreadNotificationCount} /></button>}
                        {!user && <button className="header-auth" type="button" onClick={() => setAuthOpen(true)}>Log in <span>↗</span></button>}
                    </div>
                </div>
                {user?.role === 'BUYER' ? <nav className="buyer-main-nav" aria-label="Buyer navigation">{buyerNavigation.map((item) => {
                    const badgeCount = item.id === 'notifications'
                        ? buyerUnreadNotificationCount
                        : item.id === 'chats' ? buyerUnreadChatCount : 0;
                    const badgeLabel = badgeCount > 0
                        ? item.id === 'chats'
                            ? navigationBadgeLabel(badgeCount, 'unread message', 'unread messages')
                            : navigationBadgeLabel(badgeCount, 'unread notification', 'unread notifications')
                        : '';
                    return <button type="button" key={item.id} className={buyerTab === item.id ? 'active' : ''} aria-current={buyerTab === item.id ? 'page' : undefined} aria-label={badgeLabel ? `${item.label}, ${badgeLabel}` : item.label} title={badgeLabel ? `${item.label}, ${badgeLabel}` : item.label} onClick={() => navigateBuyerTab(item.id)}><BuyerNavigationIcon name={item.id} /><span className="buyer-nav-label">{item.label}</span><NavigationBadge count={badgeCount} /></button>;
                })}</nav> : <nav className="quick-promo-nav" aria-label="Marketplace shortcuts">
                    <a href="#top-products" onClick={(event) => openMarketplaceView(event, 'top')}><span className="quick-promo-icon"><MarketplaceNavIcon name="top" /></span><span>Top Livestock</span></a>
                    <a href="#promotions" onClick={(event) => openMarketplaceView(event, 'promotions')}><span className="quick-promo-icon"><MarketplaceNavIcon name="promotion" /></span><span>Promotions</span></a>
                    <a href="#chats" onClick={(event) => { event.preventDefault(); navigateBuyerTab('chats'); }}><span className="quick-promo-icon"><BuyerNavigationIcon name="chats" /></span><span>Chats</span></a>
                    <a href="#new-products" onClick={(event) => openMarketplaceView(event, 'newest')}><span className="quick-promo-icon"><MarketplaceNavIcon name="fresh" /></span><span>Fresh Arrivals</span></a>
                </nav>}
            </header>
            {installPrompt.show && !authOpen && <InstallFarmgatePrompt
                canInstall={installPrompt.canInstall}
                installing={installPrompt.installing}
                error={installPrompt.installError}
                onInstall={() => void installPrompt.install()}
                onDismiss={installPrompt.dismiss}
            />}
            {user?.role === 'BUYER' && <BuyerCart open={cartOpen} onClose={() => setCartOpen(false)} onCheckout={() => { setCheckoutBuyNow(null); setCartOpen(false); setCheckoutOpen(true); }} onCartCountChange={setCartCount} onError={reportError} />}
            {checkoutOpen && user?.role === 'BUYER' && <CheckoutPage user={user} buyNow={checkoutBuyNow} onCancel={() => setCheckoutOpen(false)} onManageAddresses={() => { setCheckoutOpen(false); navigateBuyerTab('profile', 'addresses'); }} onComplete={(_orderId, fromCart) => { if (fromCart) setCartCount(0); setCheckoutOpen(false); setCheckoutBuyNow(null); }} onError={reportError} />}
            <>
            {legalPage ? <FarmgateLegalInformation page={legalPage} /> : orderDetailsId !== null && user?.role === 'BUYER' ? <React.Suspense fallback={<section className="buyer-profile-main" aria-busy="true"><p className="buyer-orders-loading">Loading order details...</p></section>}><OrderDetailsPage orderId={orderDetailsId} user={user} onBack={navigateOrderList} onChatWithSeller={(sellerId) => void startOrderChat(sellerId, orderDetailsId)} onOpenSeller={navigateSellerShop} onError={reportError} /></React.Suspense> : productListingId !== null ? <ListingDetails listingId={productListingId} canPurchase={user?.role === 'BUYER'} canReport={user?.role === 'BUYER'} onBack={backFromProductDetails} onOpenListing={(id, relatedListings) => navigateContextListing(id, relatedListings)} onOpenSeller={navigateSellerShop} onAddToCart={addListingToCart} onBuyNow={buyListingNow} onError={reportError} /> : productBrowseListingId !== null ? <ProductBrowsePage
                listingId={productBrowseListingId}
                listings={browseContext.kind === 'fixed' ? browseContext.listings : listings}
                isMarketplaceContext={browseContext.kind === 'marketplace'}
                canPurchase={user?.role === 'BUYER'}
                cartCount={cartCount}
                unreadChatCount={buyerUnreadChatCount}
                unreadNotificationCount={buyerUnreadNotificationCount}
                activeTab={buyerTab}
                hasMore={browseContext.kind === 'marketplace' && listingPage < listingLastPage}
                loadingMore={marketplaceLoadingMore || marketplaceLoading}
                marketplaceLoading={marketplaceLoading}
                onBack={leaveProductBrowse}
                onOpenDetails={navigateListingDetails}
                onOpenSeller={navigateSellerShop}
                onOpenCart={() => user?.role === 'BUYER' ? setCartOpen(true) : setAuthOpen(true)}
                onOpenNotifications={() => navigateBuyerTab('notifications')}
                onNavigateTab={navigateBuyerTab}
                onNavigateMarketplaceView={navigateMarketplace}
                onSignIn={() => setAuthOpen(true)}
                onChat={startListingChat}
                onLoadMore={() => setListingPage((page) => page + 1)}
                onAddToCart={addListingToCart}
                onBuyNow={buyListingNow}
                onRequireLogin={() => setAuthOpen(true)}
                onManageAddresses={() => navigateBuyerTab('profile', 'addresses')}
                onError={reportError}
            /> : sellerShopId !== null ? <SellerShopPage sellerId={sellerShopId} onOpenListing={(id, shopListings) => navigateContextListing(id, shopListings)} onMessageSeller={(sellerId) => void messageSellerFromShop(sellerId)} onBack={() => navigateMarketplace('all')} onError={reportError} canEstimateDelivery={user?.role === 'BUYER'} canFollow={user?.role === 'BUYER'} onRequireLogin={() => setAuthOpen(true)} onManageAddresses={() => navigateBuyerTab('profile', 'addresses')} /> : user?.role === 'BUYER' && buyerTab === 'chats' ? <AIChatPage role="BUYER" initialConversationId={chatDetails.conversationId ?? undefined} orderId={chatDetails.orderId ?? undefined} onUnreadMessagesRead={refreshBuyerNavigationCounts} onOpenOrder={navigateOrderDetails} /> : !user && buyerTab === 'chats' ? <GuestAIChatPage onBack={() => navigateMarketplace('all')} /> : user?.role === 'BUYER' && buyerTab === 'notifications' ? <NotificationsPage onOpenOrder={navigateOrderDetails} onOpenConversation={navigateBuyerChat} onOpenEvent={navigateCalendarEvent} onOpenPromotion={navigatePromotionDetail} onNotificationsRead={clearBuyerNotificationBadge} onOpenSettings={() => navigateBuyerTab('profile', 'notification-settings')} /> : buyerTab === 'profile' && user?.role === 'BUYER' ? <React.Suspense fallback={<section className="buyer-profile-main" aria-busy="true"><p className="buyer-orders-loading">Loading your account...</p></section>}><BuyerProfile user={user} onUserUpdated={setUser} onLogout={logout} onSwitchAccount={switchAccount} onNavigateHome={() => navigateBuyerTab('home')} onOpenOrder={navigateOrderDetails} initialSection={buyerProfileInitialSection} /></React.Suspense> : isPromotionsPage ? <PromotionsPage initialTab={promotionsTab} onTabChange={navigatePromotions} onOpenListing={(id) => navigateListingBrowse(id, { kind: 'fixed', listings: [] })} onOpenSeller={navigateSellerShop} showCalendar={user?.role === 'BUYER'} canEstimateDelivery={user?.role === 'BUYER'} onManageAddresses={() => navigateBuyerTab('profile', 'addresses')} /> : <>
            <div className="marketplace-top">
                <section className="promo-market-grid" aria-label="FarmGate promotions" data-mobile-feature={mobileFeatureTab}>
                    <div className="promo-feature-track" ref={promoFeatureTrackRef} onPointerDown={pausePromoAutoScroll} onPointerEnter={pausePromoAutoScroll} onFocusCapture={pausePromoAutoScroll} onScroll={syncMobileFeature}>
                        <article className="promo-main">
                            <div className="promo-main-copy"><p className="eyebrow">Local livestock marketplace</p><h1>Good animals.<br /><em>Fair trade.</em></h1><p className="intro-copy">Find trusted livestock from local farmers, with transparent pricing and delivery all the way to your door.</p></div>
                            <div className="promo-main-image"><img src={mainPromoPhoto.url} alt={mainPromoPhoto.alt} fetchPriority="high" /></div>
                        </article>
                        <div className="promo-side-banners" role="group" aria-label="Featured livestock and promotions">
                            <MarketplaceShowcaseCard
                                kind="new"
                                listings={listings}
                                fallbackImage={newListingsPhoto}
                                emptyMessage={marketplaceLoading ? 'Loading the newest livestock' : 'Explore the latest livestock'}
                                onOpenListing={(id, contextListings) => navigateContextListing(id, contextListings)}
                                onViewAll={(event) => openMarketplaceView(event, 'newest')}
                            />
                            <MarketplaceShowcaseCard
                                kind="promotion"
                                listings={showcasePromotions}
                                fallbackImage={mainPromoPhoto}
                                emptyMessage={showcasePromotionsLoading ? 'Loading current offers' : showcasePromotionsError ? 'Offers temporarily unavailable' : 'No active offers right now'}
                                onOpenListing={(id, contextListings) => navigateContextListing(id, contextListings)}
                                onViewAll={(event) => {
                                    if (showcasePromotionsError) {
                                        event.preventDefault();
                                        reportError(showcasePromotionsError);
                                        return;
                                    }
                                    openMarketplaceView(event, 'promotions');
                                }}
                            />
                        </div>
                    </div>
                    <div className="mobile-feature-tabs" role="group" aria-label="Featured marketplace sections">
                        <button type="button" aria-label="Show marketplace introduction" aria-pressed={mobileFeatureTab === 0} onClick={() => selectMobileFeature(0)}><span /></button>
                        <button type="button" aria-label="Show new livestock" aria-pressed={mobileFeatureTab === 1} onClick={() => selectMobileFeature(1)}><span /></button>
                        <button type="button" aria-label="Show promotions" aria-pressed={mobileFeatureTab === 2} onClick={() => selectMobileFeature(2)}><span /></button>
                    </div>
                </section>
                <nav className="marketplace-shortcuts" aria-label="Marketplace quick access">
                    <a href="#marketplace" onClick={openMarketplace}><span className="marketplace-shortcut-icon"><MarketplaceNavIcon name="livestock" /></span><span>Livestock<small>Explore</small></span></a>
                    <a href="#marketplace" onClick={openCategories}><span className="marketplace-shortcut-icon"><MarketplaceNavIcon name="categories" /></span><span>Categories<small>Browse</small></span></a>
                    <a href="#top-products" onClick={(event) => openMarketplaceView(event, 'top')}><span className="marketplace-shortcut-icon"><MarketplaceNavIcon name="top" /></span><span>Top Livestock<small>Popular</small></span></a>
                    <a href="#new-products" onClick={(event) => openMarketplaceView(event, 'newest')}><span className="marketplace-shortcut-icon"><MarketplaceNavIcon name="new" /></span><span>New Livestock Listings<small>Latest</small></span></a>
                </nav>
            </div>
            <section className="marketplace" id="marketplace" aria-label="Livestock marketplace">
                <div className="marketplace-heading"><div><p className="eyebrow">{marketplaceView === 'top' ? 'Most buyer interest' : marketplaceView === 'newest' ? 'Recently published' : marketplaceView === 'promotions' ? 'Seller offers' : 'The market'}</p><h2>{marketplaceView === 'top' ? 'Top Livestock' : marketplaceView === 'newest' ? 'New Livestock Listings' : marketplaceView === 'promotions' ? 'Promotions & Deals' : 'Available livestock'}</h2></div><span>{marketplaceLoading ? 'Updating...' : `${listingTotal} ${marketplaceView === 'promotions' ? 'offers' : 'results'}`}</span></div>
                <div className="marketplace-filter-toolbar">
                    <form className="marketplace-tools" role="search" aria-label="Search livestock listings" onSubmit={(event) => void runAiListingSearch(event)}>
                        <div className="marketplace-search-box">
                            <label className="search-field"><span className="sr-only">Search livestock</span><input type="search" value={search} onChange={(event) => { nearbyRequestId.current += 1; setAiSearchLoading(false); setSearch(event.target.value); if (aiSearchFilters) setCategoryId(''); setAiSearchFilters(null); setAiSearchResultsReady(false); setAiSearchError(''); setNearbyError(''); setListingPage(1); }} placeholder="Search by animal, breed, details, or try “goat near me”" /></label>
                            <button className={`marketplace-ai-search-button${aiSearchLoading ? ' is-loading' : ''}`} type="submit" aria-label={aiSearchLoading ? 'Searching livestock with AI' : 'Search livestock with AI'} title={aiSearchLoading ? 'Searching livestock with AI' : 'Search livestock with AI'} aria-busy={aiSearchLoading} disabled={aiSearchLoading || search.trim().length < 3}>
                                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 15 .7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7L19 15Z" /></svg>
                            </button>
                        </div>
                    </form>
                    <nav className="category-nav" aria-label="Livestock categories" onWheel={(event) => { if (event.deltaY !== 0) event.currentTarget.scrollLeft += event.deltaY; }}><button className={!categoryId ? 'active' : ''} type="button" onClick={() => chooseMarketplaceCategory('')}>All livestock</button>{categories.map((category) => <button className={categoryId === String(category.id) ? 'active' : ''} key={category.id} type="button" onClick={() => chooseMarketplaceCategory(String(category.id))}>{category.name}</button>)}</nav>
                </div>
                {aiSearchError && <p className="marketplace-ai-search-error" role="alert">{aiSearchError}</p>}
                {nearbyError && <p className="marketplace-ai-search-error" role="alert">{nearbyError}</p>}
                {(aiSearchFilters || nearbyCoordinates) && <div className="marketplace-ai-search-result">
                    <div role="status" aria-live="polite"><strong>{nearbyCoordinates ? 'Nearby livestock' : 'AI search results'}</strong><p>{nearbyCoordinates ? 'Showing livestock near your current location' : `Showing livestock matching: ${aiSearchDescription}`}</p>{aiSearchFilters?.interpretation_note && <p>{aiSearchFilters.interpretation_note}</p>}<span>{marketplaceError ? 'Matching listings could not be loaded.' : marketplaceLoading || !aiSearchResultsReady ? 'Finding matching listings…' : `${listingTotal} ${listingTotal === 1 ? 'listing' : 'listings'} found`}</span></div>
                    <button type="button" onClick={clearMarketplaceSearch}>Clear AI search</button>
                    {aiSearchFilters && <ExpandableFilters activeFilterCount={Object.entries(aiSearchFilters).filter(([key, value]) => !['keywords', 'interpretation_note', 'sort'].includes(key) && value !== null && value !== '').length}>
                        <fieldset className="marketplace-ai-filter-controls">
                        <legend>Adjust search filters</legend>
                        <label><span>Category</span><select aria-label="AI search category" value={aiSearchFilters.category_id ?? ''} onChange={(event) => {
                            const nextCategory = event.target.value ? Number(event.target.value) : null;
                            updateAiSearchFilter('category_id', nextCategory);
                            setCategoryId(nextCategory ? String(nextCategory) : '');
                        }}><option value="">All categories</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
                        <label><span>Sex</span><select aria-label="AI search sex" value={aiSearchFilters.sex ?? ''} onChange={(event) => updateAiSearchFilter('sex', event.target.value === 'male' || event.target.value === 'female' ? event.target.value : null)}><option value="">Any</option><option value="female">Female</option><option value="male">Male</option></select></label>
                        <label><span>Min age (months)</span><input type="number" min="0" max="600" aria-label="Minimum age in months" value={aiSearchFilters.min_age_months ?? ''} onChange={(event) => updateAiSearchFilter('min_age_months', event.target.value === '' ? null : Number(event.target.value))} /></label>
                        <label><span>Max age (months)</span><input type="number" min="0" max="600" aria-label="Maximum age in months" value={aiSearchFilters.max_age_months ?? ''} onChange={(event) => updateAiSearchFilter('max_age_months', event.target.value === '' ? null : Number(event.target.value))} /></label>
                        <label><span>Min price (₱)</span><input type="number" min="0" step="0.01" aria-label="Minimum price" value={aiSearchFilters.min_price ?? ''} onChange={(event) => updateAiSearchFilter('min_price', event.target.value === '' ? null : Number(event.target.value))} /></label>
                        <label><span>Max price (₱)</span><input type="number" min="0" step="0.01" aria-label="Maximum price" value={aiSearchFilters.max_price ?? ''} onChange={(event) => updateAiSearchFilter('max_price', event.target.value === '' ? null : Number(event.target.value))} /></label>
                        <label><span>Min estimated weight (kg/animal)</span><input type="number" min="0.01" step="0.01" aria-label="Minimum estimated animal weight in kilograms" value={aiSearchFilters.min_estimated_weight_kg ?? ''} onChange={(event) => updateAiSearchFilter('min_estimated_weight_kg', event.target.value === '' ? null : Number(event.target.value))} /></label>
                        <label><span>Max estimated weight (kg/animal)</span><input type="number" min="0.01" step="0.01" aria-label="Maximum estimated animal weight in kilograms" value={aiSearchFilters.max_estimated_weight_kg ?? ''} onChange={(event) => updateAiSearchFilter('max_estimated_weight_kg', event.target.value === '' ? null : Number(event.target.value))} /></label>
                        {aiSearchFilters.quantity_unit && <>
                            <label><span>Stock unit</span><select aria-label="Stock quantity unit" value={aiSearchFilters.quantity_unit} onChange={(event) => {
                                const unit = event.target.value === 'HEAD' || event.target.value === 'KG' ? event.target.value : null;
                                updateAiSearchFilter('quantity_unit', unit);
                                updateAiSearchFilter('pricing_type', unit === 'HEAD' ? 'PER_HEAD' : unit === 'KG' ? 'PER_KILO' : null);
                            }}><option value="HEAD">Head</option><option value="KG">Kilograms</option></select></label>
                            <label><span>Min stock</span><input type="number" min="1" step="1" aria-label="Minimum available stock quantity" value={aiSearchFilters.min_quantity ?? ''} onChange={(event) => updateAiSearchFilter('min_quantity', event.target.value === '' ? null : Number(event.target.value))} /></label>
                            <label><span>Max stock</span><input type="number" min="1" step="1" aria-label="Maximum available stock quantity" value={aiSearchFilters.max_quantity ?? ''} onChange={(event) => updateAiSearchFilter('max_quantity', event.target.value === '' ? null : Number(event.target.value))} /></label>
                        </>}
                        <label><span>Price unit</span><select aria-label="Price unit" disabled={aiSearchFilters.quantity_unit !== null} value={aiSearchFilters.pricing_type ?? ''} onChange={(event) => updateAiSearchFilter('pricing_type', event.target.value === 'PER_HEAD' || event.target.value === 'PER_KILO' ? event.target.value : null)}><option value="">Any unit</option><option value="PER_HEAD">Per head</option><option value="PER_KILO">Per kilogram</option></select></label>
                        </fieldset>
                    </ExpandableFilters>}
                </div>}
                {marketplaceError && <div className="marketplace-error" role="alert"><p>{marketplaceError}</p><button type="button" disabled={marketplaceLoading || marketplaceLoadingMore} onClick={() => setMarketplaceRetry((retry) => retry + 1)}>{marketplaceLoading || marketplaceLoadingMore ? 'Retrying...' : 'Try again'}</button></div>}
                {marketplaceLoading
                    ? <div className="listing-grid loading-grid">{[1, 2, 3].map((item) => <div className="listing-skeleton" key={item} />)}</div>
                    : <div className="listing-grid" tabIndex={0} aria-label="Available livestock listings. Scroll down to browse.">
                        {[0, 1].map((columnIndex) => <div className="listing-grid-column" key={columnIndex}>
                            {listings.map((listing, listingIndex) => ({ listing, listingIndex }))
                                .filter(({ listingIndex }) => listingIndex % 2 === columnIndex)
                                .map(({ listing, listingIndex }) => <article className="listing-card" key={listing.id} style={{ order: listingIndex }}>
                                    <a className="listing-image-link" href={`#listing/${listing.id}`} onClick={(event) => {
                                        event.preventDefault();
                                        if (window.matchMedia('(min-width: 761px)').matches) {
                                            navigateListingDetails(listing.id);
                                        } else {
                                            navigateMarketplaceListing(listing.id);
                                        }
                                    }}>
                                        <div className="listing-image-wrap">
                                            {listing.images[0]
                                                ? <img src={listing.images[0].url} alt={listing.images[0].alt_text ?? listing.name} />
                                                : <span className="listing-image-placeholder">{listing.name.slice(0, 1)}</span>}
                                            <span className="listing-type">{listing.pricing_type === 'PER_KILO' ? 'Per kilo' : 'Per head'}</span>
                                        </div>
                                    </a>
                                    <div className="listing-card-body">
                                        <a className="listing-details-link" href={`#browse-listing/${listing.id}`} onClick={(event) => { event.preventDefault(); navigateMarketplaceListing(listing.id); }}>
                                            <p className="eyebrow">{listing.category.name}</p>
                                            <h3>{listing.name}</h3>
                                            <p>{listing.breed ?? 'Healthy livestock'} <span className="muted-separator">/</span> {listing.quantity} {listing.pricing_type === 'PER_KILO' ? 'kg available' : 'head available'}</p>
                                            {(aiSearchFilters || search.trim()) && <div className="listing-ai-summary">
                                                <strong>Livestock details</strong>
                                                <p className="listing-ai-description">{listing.description?.trim() || 'The seller has not added a description.'}</p>
                                                <dl>
                                                    {listing.sex && <div><dt>Sex</dt><dd>{listing.sex}</dd></div>}
                                                    {listing.age_months != null && <div><dt>Age</dt><dd>{formatListingAge(listing.age_months)}</dd></div>}
                                                    {listing.estimated_weight_kg != null && <div><dt>Estimated weight</dt><dd>{listing.estimated_weight_kg} kg per animal</dd></div>}
                                                    {listing.health_information && <div><dt>Health</dt><dd>{listing.health_information}</dd></div>}
                                                    {listing.vaccination_information && <div><dt>Vaccination</dt><dd>{listing.vaccination_information}</dd></div>}
                                                </dl>
                                            </div>}
                                            {listing.promotion && <span className="listing-promotion-badge">{listing.promotion.name}</span>}
                                            <div className={`listing-price${listing.promotion ? ' has-promotion' : ''}`}>
                                                {listing.promotion && <del>{pesoPrice.format(Number(listing.original_price))}</del>}
                                                <strong>{pesoPrice.format(Number(listing.current_price ?? (listing.pricing_type === 'PER_KILO' ? listing.price_per_kilo : listing.price_per_head)))} <small>/ {listing.pricing_type === 'PER_KILO' ? 'kg' : 'head'}</small></strong>
                                                {listing.promotion && <small className="listing-savings">Save {pesoPrice.format(Number(listing.original_price) - Number(listing.current_price))} per unit</small>}
                                            </div>
                                        </a>
                                        <ListingCardInsights listing={listing} canEstimateDelivery={user?.role === 'BUYER'} estimate={marketplaceDelivery.estimates[listing.id]} destinationLabel={marketplaceDelivery.destinationLabel} addressLoading={marketplaceDelivery.addressLoading} estimateLoading={marketplaceDelivery.estimateLoading} error={marketplaceDelivery.error} onManageAddress={() => navigateBuyerTab('profile', 'addresses')} onRetry={marketplaceDelivery.retry} />
                                    </div>
                                </article>)}
                        </div>)}
                    </div>}
                {!marketplaceLoading && !marketplaceError && !listings.length && <div className="empty-state"><span className="empty-icon">⌕</span><strong>{marketplaceView === 'promotions' ? 'No active promotions yet' : 'No livestock found'}</strong><p>{marketplaceView === 'promotions' ? 'There are no discounted listings available right now. Browse active livestock listings instead.' : 'Try a different search or browse all categories.'}</p><button type="button" onClick={() => navigateMarketplace('all')}>{marketplaceView === 'promotions' ? 'Browse all livestock' : 'Reset search'}</button></div>}
                {!marketplaceLoading && listings.length > 0 && listingPage < listingLastPage && <div className="marketplace-load-more">
                    <button type="button" disabled={marketplaceLoadingMore || Boolean(marketplaceError)} aria-busy={marketplaceLoadingMore} onClick={() => setListingPage((page) => page + 1)}>
                        {marketplaceLoadingMore ? 'Loading more livestock...' : 'Load more livestock'}
                    </button>
                    <span>Showing {listings.length} of {listingTotal} listings</span>
                </div>}
            </section>
            {user && user.role !== 'BUYER' && <section className="account-panel" aria-live="polite"><p className="eyebrow">Your account</p><h2>Welcome back, {user.name.split(' ')[0]}.</h2><p className="account-email">{user.email}</p><p className="role-badge">{user.role}</p><button type="button" onClick={logout}>Log out <span>↗</span></button></section>}
            {phoneVerificationPrompt && user && <RegistrationPhoneVerificationDialog user={user} code={phoneCode} error={phoneFlowError} message={phoneFlowMessage} loading={phoneFlowLoading} onCodeChange={setPhoneCode} onVerify={verifyRegistrationPhone} onResend={() => void resendRegistrationPhoneCode()} onClose={() => setPhoneVerificationPrompt(false)} />}
            </>}
            {showMobileMarketplaceNavigation && <MobileBottomNavigation
                className="mobile-marketplace-nav"
                navigationLabel="Mobile marketplace navigation"
            >
                <button type="button" className={user?.role === 'BUYER' ? buyerTab === 'home' && !isPromotionsPage ? 'active' : '' : !isPromotionsPage && buyerTab !== 'chats' && marketplaceView === 'all' ? 'active' : ''} aria-current={user?.role === 'BUYER' ? buyerTab === 'home' && !isPromotionsPage ? 'page' : undefined : !isPromotionsPage && buyerTab !== 'chats' && marketplaceView === 'all' ? 'page' : undefined} onClick={() => navigateMarketplace('all')}><BuyerNavigationIcon name="home" /><span>Home</span></button>
                <button type="button" className={isPromotionsPage ? 'active' : ''} aria-current={isPromotionsPage ? 'page' : undefined} onClick={() => user?.role === 'BUYER' ? navigateBuyerTab('promotions') : navigateMarketplace('promotions')}><BuyerNavigationIcon name="promotions" /><span>Promotions</span></button>
                {user?.role === 'BUYER'
                    ? <button type="button" className={buyerTab === 'chats' ? 'active' : ''} aria-current={buyerTab === 'chats' ? 'page' : undefined} aria-label={buyerUnreadChatCount > 0 ? `Chats, ${navigationBadgeLabel(buyerUnreadChatCount, 'unread message', 'unread messages')}` : 'Chats'} onClick={() => navigateBuyerTab('chats')}><BuyerNavigationIcon name="chats" /><span>Chats</span><NavigationBadge count={buyerUnreadChatCount} /></button>
                    : <button type="button" className={!user && buyerTab === 'chats' ? 'active' : ''} aria-current={!user && buyerTab === 'chats' ? 'page' : undefined} onClick={() => navigateBuyerTab('chats')}><BuyerNavigationIcon name="chats" /><span>Chats</span></button>}
                <button type="button" className={user?.role === 'BUYER' && buyerTab === 'profile' ? 'active' : ''} aria-current={user?.role === 'BUYER' && buyerTab === 'profile' ? 'page' : undefined} onClick={() => user?.role === 'BUYER' ? navigateBuyerTab('profile') : setAuthOpen(true)}><BuyerNavigationIcon name="profile" /><span>Account</span></button>
            </MobileBottomNavigation>}
            {!authOpen && <FarmgatePageBottomLegal />}
            {!user && authOpen && (
                <div className={`modal-backdrop${isBrandedAuthView ? ' farmgate-login-backdrop' : ''}`} role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setAuthOpen(false); }}>
                    <section className={`auth-modal${isBrandedAuthView ? ' farmgate-login-page' : ''}${!isLoginView ? ' farmgate-registration-modal' : ''}`} role="dialog" aria-modal="true" aria-labelledby="auth-title">
                        <button className="modal-close" type="button" aria-label="Close login dialog" onClick={() => setAuthOpen(false)}>×</button>
                        {isLoginView ? (
                            <>
                                <div className="farmgate-login-grid">
                                    <FarmgateAuthVisual onBack={() => { setAuthOpen(false); navigateMarketplace('all'); }} />
                                    <section className={`farmgate-login-panel${isLoginView ? '' : ' farmgate-registration-panel'}`} aria-labelledby="auth-title">
                                        <FarmgateBrand />
                                        <div className="farmgate-login-role-switcher" role="group" aria-label="Select account type">
                                            {([
                                                { id: 'buyer', label: 'Buyer' },
                                                { id: 'seller', label: 'Seller' },
                                                { id: 'rider', label: 'Rider' },
                                            ] as const).map((loginRole) => <button
                                                key={loginRole.id}
                                                type="button"
                                                className={`farmgate-login-role${selectedLoginRole === loginRole.id ? ' is-active' : ''}`}
                                                aria-pressed={selectedLoginRole === loginRole.id}
                                                disabled={authSubmitting}
                                                onClick={() => { setSelectedLoginRole(loginRole.id); setError(null); }}
                                            >
                                                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                                    {loginRole.id === 'buyer' && <><path d="M3 8h18l-1.6 12H4.6L3 8Z" /><path d="M8 9V6a4 4 0 0 1 8 0v3" /></>}
                                                    {loginRole.id === 'seller' && <><path d="M3 10h18v10H3z" /><path d="m2 10 2-6h16l2 6" /><path d="M8 20v-6h8v6M3 10c0 1.1.9 2 2 2s2-.9 2-2c0 1.1.9 2 2 2s2-.9 2-2c0 1.1.9 2 2 2s2-.9 2-2c0 1.1.9 2 2 2s2-.9 2-2" /></>}
                                                    {loginRole.id === 'rider' && <><path d="M3 6h11v12H3z" /><path d="M14 10h4l3 4v4h-7" /><circle cx="7.5" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></>}
                                                </svg>
                                                <span>{loginRole.label}</span>
                                            </button>)}
                                        </div>
                                        <div className="farmgate-login-heading">
                                            <h1 id="auth-title">{selectedLoginRole[0].toUpperCase() + selectedLoginRole.slice(1)} Login</h1>
                                            <p>{selectedLoginRole === 'buyer'
                                                ? 'Discover and purchase livestock.'
                                                : selectedLoginRole === 'seller'
                                                    ? 'Manage your livestock and orders.'
                                                    : 'Manage your deliveries and earnings.'}</p>
                                        </div>
                                        <form ref={authFormRef} className="farmgate-login-form" noValidate onSubmit={submit} aria-busy={authSubmitting}>
                                            <ValidatedField
                                                id="login-email"
                                                name="email"
                                                serverError={authValidation.serverErrors.email}
                                                validationTrigger={authSubmitAttempt}
                                                label="Email address"
                                                type="email"
                                                autoComplete="username"
                                                placeholder="Enter your email"
                                                value={email}
                                                onChange={(value) => { authValidation.markFieldChanged('email'); setEmail(value); setError(null); }}
                                                validate={authValidation.validatorFor('email')}
                                                leadingIcon={<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>}
                                                required
                                            />
                                            <ValidatedField
                                                id="login-password"
                                                name="password"
                                                serverError={authValidation.serverErrors.password}
                                                validationTrigger={authSubmitAttempt}
                                                label="Password"
                                                type="password"
                                                autoComplete="current-password"
                                                placeholder="Enter your password"
                                                value={password}
                                                onChange={(value) => { authValidation.markFieldChanged('password'); setPassword(value); setError(null); }}
                                                validate={authValidation.validatorFor('password')}
                                                leadingIcon={<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /><path d="M12 14v3" /></svg>}
                                                required
                                            />
                                            <div className="farmgate-login-options">
                                                <label className="farmgate-login-remember">
                                                    <input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />
                                                    <span>Remember me</span>
                                                </label>
                                                <button type="button" className="auth-forgot-password" onClick={() => changeAuthView('forgot')}>Forgot password?</button>
                                            </div>
                                            {(authValidation.formError || error) && <p className="error" role="alert">{authValidation.formError || error}</p>}
                                            <button type="submit" className="farmgate-login-submit" disabled={loading || authSubmitting}>
                                                {authSubmitting && <span className="farmgate-login-spinner" aria-hidden="true" />}
                                                <span>{authSubmitting ? 'Signing in...' : `Sign in as ${selectedLoginRole[0].toUpperCase() + selectedLoginRole.slice(1)}`}</span>
                                                {!authSubmitting && <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>}
                                            </button>
                                        </form>
                                        <p className="farmgate-login-create">{selectedLoginRole === 'seller' ? 'New to Farmgate?' : selectedLoginRole === 'rider' ? 'Interested in delivering?' : 'New to Farmgate?'} <button type="button" onClick={registerForSelectedRole}>{selectedLoginRole === 'seller' ? 'Become a seller' : selectedLoginRole === 'rider' ? 'Become a rider' : 'Create account'}</button></p>
                                        {selectedLoginRole !== 'rider' && <>
                                            <div className="auth-divider"><span>or</span></div>
                                            <button className="google-auth-button" type="button" onClick={() => window.location.assign(`/api/auth/google/redirect?role=${selectedLoginRole.toUpperCase()}`)}>
                                                <span className="google-auth-mark" aria-hidden="true">G</span>
                                                Continue with Google
                                            </button>
                                        </>}
                                        <button
                                            type="button"
                                            className="farmgate-login-back"
                                            onClick={() => { setAuthOpen(false); navigateMarketplace('all'); }}
                                        >
                                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m12 19-7-7 7-7" /><path d="M5 12h14" /></svg>
                                            Back to marketplace
                                        </button>
                                        <FarmgateHelpLegal onNavigate={() => setAuthOpen(false)} />
                                    </section>
                                </div>
                                <FarmgatePageBottomLegal onNavigate={() => setAuthOpen(false)} />
                            </>
                        ) : authView === 'forgot' ? (
                            <>
                                <div className="mode-switch" role="tablist" aria-label="Account action">
                                    <button type="button" className={mode === 'login' ? 'selected' : ''} onClick={() => changeAuthMode('login')}>Log in</button>
                                    <button type="button" className={mode === 'register' ? 'selected' : ''} onClick={() => changeAuthMode('register')}>Create account</button>
                                </div>
                                <h2 id="auth-title">Reset your password</h2>
                                <ForgotPasswordForm initialEmail={email} onBack={() => changeAuthView('credentials')} />
                            </>
                        ) : (
                            <>
                                <div className="farmgate-login-grid">
                                    <FarmgateAuthVisual onBack={() => { setAuthOpen(false); navigateMarketplace('all'); }} />
                                    <section className="farmgate-login-panel farmgate-registration-panel" aria-labelledby="auth-title">
                                        <FarmgateBrand />
                                        <div className="farmgate-login-heading">
                                            <h1 id="auth-title">Join the marketplace</h1>
                                            <p>Create your Farmgate account to get started.</p>
                                        </div>
                                        <div className="farmgate-registration-role-select">
                                            <ValidatedField as="select" label="Account type" value={role} onChange={(value) => setRole(value as 'BUYER' | 'SELLER')}>
                                                <option value="BUYER">Buyer</option>
                                                <option value="SELLER">Seller</option>
                                            </ValidatedField>
                                        </div>
                                        {role === 'SELLER' ? <SellerAccountForm
                                            mode="regular"
                                            initialName={name}
                                            initialEmail={email}
                                            onSuccess={(registeredUser) => {
                                                setUser(registeredUser);
                                                setAuthOpen(false);
                                                showSuccess('Seller account created. Welcome to FARMGATE.');
                                            }}
                                        /> : <form ref={authFormRef} className="farmgate-login-form" noValidate onSubmit={submit} aria-busy={loading}>
                                            <ValidatedField name="name" serverError={authValidation.serverErrors.name} validationTrigger={authSubmitAttempt} label="Name" value={name} onChange={(value) => { authValidation.markFieldChanged('name'); setName(value); setError(null); }} validate={authValidation.validatorFor('name')} />
                                            <ValidatedField name="phoneNumber" serverError={authValidation.serverErrors.phoneNumber} validationTrigger={authSubmitAttempt} label="Phone number" type="tel" value={phoneNumber} onChange={updateSellerRegistrationPhoneNumber} validate={authValidation.validatorFor('phoneNumber')} />
                                            <ValidatedField name="email" serverError={authValidation.serverErrors.email} validationTrigger={authSubmitAttempt} label="Email" type="email" value={email} onChange={(value) => { authValidation.markFieldChanged('email'); setEmail(value); setError(null); }} validate={authValidation.validatorFor('email')} />
                                            <ValidatedField name="password" serverError={authValidation.serverErrors.password} validationTrigger={authSubmitAttempt} label="Password" type="password" value={password} onChange={(value) => { authValidation.markFieldChanged('password'); setPassword(value); setError(null); }} validate={authValidation.validatorFor('password')} minLength={passwordPolicy.minimumLength} />
                                            <ValidatedField name="passwordConfirmation" serverError={authValidation.serverErrors.passwordConfirmation} validationTrigger={authSubmitAttempt} label="Confirm password" type="password" value={passwordConfirmation} onChange={(value) => { authValidation.markFieldChanged('passwordConfirmation'); setPasswordConfirmation(value); setError(null); }} validate={authValidation.validatorFor('passwordConfirmation')} minLength={passwordPolicy.minimumLength} />
                                            {passwordPolicy.loadError && <p className="error" role="status">Current password requirements could not be loaded. The server will still validate your password.</p>}
                                            {(authValidation.formError || error) && <p className="error" role="alert">{authValidation.formError || error}</p>}
                                            <button className="farmgate-login-submit" type="submit" disabled={loading}>
                                                <span>{loading ? 'Working...' : 'Create account'}</span>
                                                <span aria-hidden="true">↗</span>
                                            </button>
                                        </form>}
                                        <p className="farmgate-login-create">Already have an account? <button type="button" onClick={() => changeAuthMode('login')}>Log in</button></p>
                                        <p className="rider-registration-link">Applying as a rider? <a href="/rider/register">Start rider registration</a></p>
                                        <button type="button" className="farmgate-login-back" onClick={() => { setAuthOpen(false); navigateMarketplace('all'); }}>
                                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m12 19-7-7 7-7" /><path d="M5 12h14" /></svg>
                                            Back to marketplace
                                        </button>
                                        <FarmgateHelpLegal onNavigate={() => setAuthOpen(false)} />
                                    </section>
                                </div>
                                <FarmgatePageBottomLegal onNavigate={() => setAuthOpen(false)} />
                            </>
                        )}
                    </section>
                </div>
            )}
            </>
        </main>
    );
}

declare global {
    interface Window {
        __FARMGATE_ROOT__?: ReturnType<typeof createRoot>;
    }
}

const appElement = document.getElementById('app');
if (!appElement) {
    throw new Error('FARMGATE app root element not found.');
}

const root = window.__FARMGATE_ROOT__ ?? createRoot(appElement);
window.__FARMGATE_ROOT__ = root;

function FarmgateRoot() {
    const [hash, setHash] = React.useState(window.location.hash);

    React.useEffect(() => {
        if (!installedPwa) return undefined;

        function handlePwaContextMenu(event: MouseEvent): void {
            const target = event.target;
            if (!(target instanceof Element)) return;

            if (target.closest(
                'input, textarea, ' +
                '[contenteditable]:not([contenteditable="false"]), ' +
                '.allow-text-selection, .allow-context-menu',
            )) {
                return;
            }

            event.preventDefault();
        }

        document.addEventListener('contextmenu', handlePwaContextMenu);
        return () => document.removeEventListener('contextmenu', handlePwaContextMenu);
    }, []);

    React.useEffect(() => {
        let lastUnhandledErrorAt = 0;

        function reportUnexpectedError() {
            const now = Date.now();
            if (now - lastUnhandledErrorAt < 5000) {
                return;
            }
            lastUnhandledErrorAt = now;

            console.error('Farmgate encountered an unhandled client-side error.');
            showError('Something unexpected happened. Please try again.');
        }

        function handleUnhandledRejection(event: PromiseRejectionEvent) {
            event.preventDefault();
            reportUnexpectedError();
        }

        function handleWindowError(event: ErrorEvent) {
            if (!event.error) {
                return;
            }

            event.preventDefault();
            reportUnexpectedError();
        }

        function handleOffline() {
            showError('You appear to be offline. Check your internet connection and try again.');
        }

        function handleOnline() {
            showInfo('Your connection has been restored.');
        }

        window.addEventListener('unhandledrejection', handleUnhandledRejection);
        window.addEventListener('error', handleWindowError);
        window.addEventListener('offline', handleOffline);
        window.addEventListener('online', handleOnline);

        if (!navigator.onLine) {
            handleOffline();
        }

        return () => {
            window.removeEventListener('unhandledrejection', handleUnhandledRejection);
            window.removeEventListener('error', handleWindowError);
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('online', handleOnline);
        };
    }, []);

    React.useEffect(() => {
        const syncHash = () => setHash(window.location.hash);
        window.addEventListener('hashchange', syncHash);
        window.addEventListener('popstate', syncHash);

        return () => {
            window.removeEventListener('hashchange', syncHash);
            window.removeEventListener('popstate', syncHash);
        };
    }, []);

    const reference = orderReferenceFromHash(hash);
    const resetPasswordPage = hash.startsWith('#reset-password');
    const forgotPasswordPage = hash === '#forgot-password';
    const loginPage = hash === '#login';
    const legalPage = farmgateLegalPageFromHash(hash);
    return <>
        <RequestProgress />
        {resetPasswordPage
            ? <PasswordResetPage hash={hash} />
            : reference
                ? <OrderVerificationPage reference={reference} />
                : <FarmgateApp initialAuthView={forgotPasswordPage ? 'forgot' : 'credentials'} legalPage={legalPage} openLoginPage={loginPage} />}
    </>;
}

root.render(
    <AppErrorBoundary>
        <>
            <FarmgateRoot />
            <AppIntro />
        </>
    </AppErrorBoundary>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        void navigator.serviceWorker.register('/service-worker.js').catch(() => {
            console.error('FARMGATE service worker registration failed.');
        });
    });
}
