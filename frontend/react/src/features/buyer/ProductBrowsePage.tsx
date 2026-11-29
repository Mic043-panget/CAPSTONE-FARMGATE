import React from 'react';
import api from '../../lib/api';
import { wholeNumber } from '../../shared/validation';
import type { Listing } from '../../shared/types';
import { ListingCardInsights } from '../../shared/components/ListingCardInsights';
import { useListingDeliveryEstimates, type ListingDeliveryEstimate } from '../../shared/hooks/useListingDeliveryEstimates';
import { NavigationBadge, navigationBadgeLabel } from '../../shared/components/NavigationBadge';
import { MobileBottomNavigation } from '../shared/RoleMobileBottomNavigation';

type BrowseBuyerTab = 'home' | 'promotions' | 'chats' | 'notifications' | 'profile';
type BrowseHeaderIconName = BrowseBuyerTab | 'top' | 'promotion' | 'fresh';

function BrowseHeaderIcon({ name }: { name: BrowseHeaderIconName }) {
    const paths: Record<BrowseHeaderIconName, React.ReactNode> = {
        home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
        promotions: <><path d="M19 5 5 19M7 7h.01M17 17h.01" /><circle cx="7" cy="7" r="3" /><circle cx="17" cy="17" r="3" /></>,
        chats: <><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" /></>,
        notifications: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
        profile: <><circle cx="12" cy="8" r="4" /><path d="M5 21a7 7 0 0 1 14 0" /></>,
        top: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9L12 3Z" />,
        promotion: <><path d="M4 5h7l9 9-6 6-10-10V5Z" /><circle cx="8" cy="9" r="1" /></>,
        fresh: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z" /></>,
    };

    return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

const pesoPrice = new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

function listingPrice(listing: Listing): number {
    return Number(listing.current_price ?? (listing.pricing_type === 'PER_KILO' ? listing.price_per_kilo : listing.price_per_head));
}

function listingUnit(listing: Listing): string {
    return listing.pricing_type === 'PER_KILO' ? 'kg' : 'head';
}

function ProductImageGallery({ listing, prioritizeFirstImage }: {
    listing: Listing;
    prioritizeFirstImage: boolean;
}) {
    const images = listing.images ?? [];
    const [activeIndex, setActiveIndex] = React.useState(0);
    const [viewerOpen, setViewerOpen] = React.useState(false);
    const trackRef = React.useRef<HTMLDivElement>(null);
    const viewerRef = React.useRef<HTMLDivElement>(null);
    const expandButtonRef = React.useRef<HTMLButtonElement>(null);
    const imageCount = images.length;

    React.useEffect(() => {
        setActiveIndex(0);
        setViewerOpen(false);
        if (trackRef.current) trackRef.current.scrollLeft = 0;
    }, [listing.id]);

    React.useEffect(() => {
        if (!viewerOpen) return undefined;
        const previousOverflow = document.body.style.overflow;
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setViewerOpen(false);
        };
        document.body.style.overflow = 'hidden';
        document.addEventListener('keydown', closeOnEscape);
        viewerRef.current?.focus();
        return () => {
            document.body.style.overflow = previousOverflow;
            document.removeEventListener('keydown', closeOnEscape);
            expandButtonRef.current?.focus();
        };
    }, [viewerOpen]);

    function moveImage(direction: number) {
        if (imageCount < 2) return;
        const nextIndex = (activeIndex + direction + imageCount) % imageCount;
        setActiveIndex(nextIndex);
        trackRef.current?.scrollTo({ left: nextIndex * trackRef.current.clientWidth, behavior: 'smooth' });
    }

    function handleGalleryScroll() {
        const track = trackRef.current;
        if (!track || !track.clientWidth) return;
        const nextIndex = Math.round(track.scrollLeft / track.clientWidth);
        setActiveIndex(Math.max(0, Math.min(imageCount - 1, nextIndex)));
    }

    function selectImage(index: number) {
        setActiveIndex(index);
        trackRef.current?.scrollTo({ left: index * (trackRef.current?.clientWidth ?? 0), behavior: 'smooth' });
    }

    function onGalleryKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            moveImage(-1);
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            moveImage(1);
        }
    }

    return <>
        <div className="product-browse-gallery">
            <div
                className="product-browse-gallery-track"
                ref={trackRef}
                role="group"
                aria-label={`${listing.name} photos`}
                tabIndex={0}
                onScroll={handleGalleryScroll}
                onKeyDown={onGalleryKeyDown}
            >
                {imageCount
                    ? images.map((image, index) => <div className="product-browse-gallery-slide" key={`${image.url}-${index}`}>
                        <img
                            src={image.url}
                            alt={image.alt_text ?? `${listing.name}, photo ${index + 1}`}
                            loading={prioritizeFirstImage && index === 0 ? 'eager' : 'lazy'}
                            fetchPriority={prioritizeFirstImage && index === 0 ? 'high' : 'auto'}
                            decoding="async"
                        />
                    </div>)
                    : <div className="product-browse-gallery-slide product-browse-gallery-placeholder" aria-label="No listing photos">
                        <span aria-hidden="true">{listing.name.slice(0, 1)}</span>
                        <strong>No photos available</strong>
                    </div>}
            </div>
            <span className="product-browse-unit-badge">{listing.pricing_type === 'PER_KILO' ? 'Per kilo' : 'Per head'}</span>
            {imageCount > 1 && <>
                <button className="product-browse-gallery-arrow previous" type="button" onClick={() => moveImage(-1)} aria-label="Show previous photo">‹</button>
                <button className="product-browse-gallery-arrow next" type="button" onClick={() => moveImage(1)} aria-label="Show next photo">›</button>
                <div className="product-browse-gallery-indicators" aria-label={`Photo ${activeIndex + 1} of ${imageCount}`}>
                    {images.map((image, index) => <button
                        key={`${image.url}-indicator-${index}`}
                        type="button"
                        className={index === activeIndex ? 'active' : ''}
                        aria-label={`Show photo ${index + 1}`}
                        aria-current={index === activeIndex ? 'true' : undefined}
                        onClick={() => selectImage(index)}
                    />)}
                </div>
                <span className="product-browse-gallery-count" aria-live="polite">{activeIndex + 1} / {imageCount}</span>
            </>}
            {imageCount > 0 && <button ref={expandButtonRef} className="product-browse-gallery-expand" type="button" onClick={() => setViewerOpen(true)} aria-label="View photo full screen">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3" /></svg>
            </button>}
        </div>
        {viewerOpen && <div className="product-image-viewer-backdrop" role="presentation" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setViewerOpen(false);
        }}>
            <section className="product-image-viewer" role="dialog" aria-modal="true" aria-label={`${listing.name} photos`} tabIndex={-1} ref={viewerRef} onKeyDown={onGalleryKeyDown}>
                <button className="product-image-viewer-close" type="button" onClick={() => setViewerOpen(false)} aria-label="Close full-screen photo viewer">×</button>
                <img src={images[activeIndex]?.url} alt={images[activeIndex]?.alt_text ?? listing.name} />
                {imageCount > 1 && <>
                    <button className="product-image-viewer-arrow previous" type="button" onClick={() => moveImage(-1)} aria-label="Show previous photo">‹</button>
                    <button className="product-image-viewer-arrow next" type="button" onClick={() => moveImage(1)} aria-label="Show next photo">›</button>
                    <span className="product-image-viewer-count" aria-live="polite">{activeIndex + 1} / {imageCount}</span>
                </>}
            </section>
        </div>}
    </>;
}

function ProductBrowseCard({ listing, estimate, destinationLabel, addressLoading, estimateLoading, deliveryError, canEstimateDelivery, onManageAddress, onRetryEstimate, onOpenDetails, onOpenSeller, onChat, onAdd, onBuy, prioritizeFirstImage }: {
    listing: Listing;
    estimate?: ListingDeliveryEstimate | null;
    destinationLabel?: string | null;
    addressLoading: boolean;
    estimateLoading: boolean;
    deliveryError: string;
    canEstimateDelivery: boolean;
    onManageAddress: () => void;
    onRetryEstimate: () => void;
    onOpenDetails: (listingId: number) => void;
    onOpenSeller: (sellerId: number) => void;
    onChat: (listing: Listing) => void;
    onAdd: (listing: Listing) => void;
    onBuy: (listing: Listing) => void;
    prioritizeFirstImage: boolean;
}) {
    const price = listingPrice(listing);
    const orders = Math.max(0, Number(listing.completed_orders_count ?? 0));
    const reviews = Math.max(0, Number(listing.review_count ?? 0));
    const rating = reviews ? Number(listing.rating_average ?? 0) : 0;
    const quantity = Math.max(0, Number(listing.quantity ?? 0));
    const description = listing.description?.trim() || 'The seller has not added a description yet.';
    const shortDescription = description.length > 220 ? `${description.slice(0, 217).trimEnd()}…` : description;
    const sellerName = listing.seller.shop_name || listing.seller.name;

    return <article className="product-browse-card" aria-labelledby={`product-browse-title-${listing.id}`} data-listing-id={listing.id}>
        <ProductImageGallery listing={listing} prioritizeFirstImage={prioritizeFirstImage} />
        <div className="product-browse-information">
            <div className="product-browse-price-row">
                <div className="product-browse-price">
                    {listing.promotion && <del>{pesoPrice.format(Number(listing.original_price))}</del>}
                    <strong>{pesoPrice.format(price)} <small>/ {listingUnit(listing)}</small></strong>
                </div>
                <span className="product-browse-orders" aria-label={`${orders} completed ${orders === 1 ? 'order' : 'orders'}`}>
                    <strong>{orders}</strong> {orders === 1 ? 'order' : 'orders'}
                </span>
            </div>
            {listing.promotion && <div className="product-browse-promotion" role="note">
                <strong>{listing.promotion.name}</strong>
                <span>{listing.promotion.discount_type === 'PERCENTAGE'
                    ? `${Number(listing.promotion.discount_value)}% off`
                    : `${pesoPrice.format(Number(listing.promotion.discount_value))} off per unit`}</span>
            </div>}
            <div className="product-browse-category-row">
                <span className="product-browse-category">{listing.category.name}</span>
                {listing.breed && <span>{listing.breed}</span>}
            </div>
            <h2 className="product-browse-title-heading"><button className="product-browse-title" type="button" id={`product-browse-title-${listing.id}`} onClick={() => onOpenDetails(listing.id)}>
                {listing.name}
            </button></h2>
            <p className="product-browse-description">{shortDescription}</p>
            <button className="product-browse-details-link" type="button" onClick={() => onOpenDetails(listing.id)}>View full listing details</button>
            <p className={`product-browse-stock${quantity < 1 ? ' unavailable' : ''}`}>
                {quantity > 0 ? `${quantity} ${listingUnit(listing)} available` : 'Currently unavailable'}
            </p>
            <div className="product-browse-rating">
                <span aria-label={`${rating.toFixed(1)} out of 5 stars`}>{reviews ? '★'.repeat(Math.max(0, Math.min(5, Math.round(rating)))) : '☆'}{reviews ? '☆'.repeat(Math.max(0, 5 - Math.min(5, Math.round(rating)))) : ''}</span>
                <strong>{rating.toFixed(1)}</strong>
                <span>{reviews} {reviews === 1 ? 'review' : 'reviews'}</span>
            </div>
            <ListingCardInsights
                listing={listing}
                showTrustStats={false}
                canEstimateDelivery={canEstimateDelivery}
                estimate={estimate}
                destinationLabel={destinationLabel}
                addressLoading={addressLoading}
                estimateLoading={estimateLoading}
                error={deliveryError}
                onManageAddress={onManageAddress}
                onRetry={onRetryEstimate}
            />
            <button className="product-browse-seller" type="button" onClick={() => onOpenSeller(listing.seller.id)}>
                {listing.seller.shop_image_url
                    ? <img src={listing.seller.shop_image_url} alt="" loading="lazy" />
                    : <span className="listing-seller-shop-avatar" aria-hidden="true">{sellerName.slice(0, 1).toUpperCase()}</span>}
                <span><small>Farm by</small><strong>{sellerName}</strong>{listing.seller.is_verified && <small className="product-browse-verified">Verified seller</small>}</span>
                <span className="product-browse-seller-chevron" aria-hidden="true">›</span>
            </button>
        </div>
        <footer className="product-browse-toolbar" aria-label={`Actions for ${listing.name}`}>
            <button className="product-browse-chat-action" type="button" onClick={() => onChat(listing)}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" /></svg>
                <span>Chat now</span>
            </button>
            <button type="button" onClick={() => onAdd(listing)} disabled={quantity < 1}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1" /><circle cx="19" cy="21" r="1" /><path d="M1 2h3l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L22 7H5" /></svg>
                <span>Add to cart</span>
            </button>
            <button className="product-browse-buy-action" type="button" onClick={() => onBuy(listing)} disabled={quantity < 1}>
                <span>Buy now</span>
                <strong>{pesoPrice.format(price)}</strong>
            </button>
        </footer>
    </article>;
}

function ProductPurchaseSheet({ listing, mode, canPurchase, onRequireLogin, onClose, onAddToCart, onBuyNow, onError }: {
    listing: Listing;
    mode: 'cart' | 'buy';
    canPurchase: boolean;
    onRequireLogin: () => void;
    onClose: () => void;
    onAddToCart: (listingId: number, quantity: number) => Promise<boolean>;
    onBuyNow: (listingId: number, quantity: number) => Promise<string | null>;
    onError: (message: string) => void;
}) {
    const unit = listingUnit(listing);
    const label = listing.pricing_type === 'PER_KILO' ? 'Kilograms' : 'Number of animals';
    const maximum = Math.max(0, Math.floor(Number(listing.quantity)));
    const [quantityText, setQuantityText] = React.useState('1');
    const [busy, setBusy] = React.useState(false);
    const price = listingPrice(listing);
    const quantityError = wholeNumber(quantityText, label, 1, maximum);
    const quantity = quantityError ? 0 : Number(quantityText);
    const total = quantity > 0 ? quantity * price : null;
    const titleId = React.useId();
    const quantityId = React.useId();
    const errorId = React.useId();

    React.useEffect(() => {
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !busy) onClose();
        };
        document.addEventListener('keydown', closeOnEscape);
        return () => document.removeEventListener('keydown', closeOnEscape);
    }, [busy, onClose]);

    async function confirmPurchase() {
        if (quantityError || busy) return;
        if (!canPurchase) {
            onRequireLogin();
            return;
        }
        setBusy(true);
        try {
            if (mode === 'cart') {
                if (await onAddToCart(listing.id, quantity)) onClose();
            } else {
                await onBuyNow(listing.id, quantity);
                onClose();
            }
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The purchase could not be completed.');
        } finally {
            setBusy(false);
        }
    }

    return <div className="product-quantity-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
    }}>
        <section className="product-quantity-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={errorId}>
            <div className="product-quantity-sheet-heading">
                <div>
                    <p className="eyebrow">{mode === 'cart' ? 'Add to cart' : 'Buy livestock'}</p>
                    <h2 id={titleId}>{listing.name}</h2>
                    <p>{pesoPrice.format(price)} / {unit} · {maximum} {unit} available</p>
                </div>
                <button type="button" aria-label="Close quantity selector" onClick={onClose} disabled={busy}>×</button>
            </div>
            <label htmlFor={quantityId}>{label} to {mode === 'cart' ? 'add' : 'buy'}</label>
            <div className="product-quantity-controls">
                <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} disabled={busy || quantity <= 1} onClick={() => setQuantityText(String(Math.max(1, quantity - 1)))}>−</button>
                <input
                    id={quantityId}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={maximum}
                    step={1}
                    value={quantityText}
                    disabled={busy || maximum < 1}
                    aria-invalid={Boolean(quantityError)}
                    aria-describedby={errorId}
                    onChange={(event) => setQuantityText(event.target.value)}
                />
                <button type="button" aria-label={`Increase ${label.toLowerCase()}`} disabled={busy || quantity >= maximum} onClick={() => setQuantityText(String(Math.min(maximum, quantity + 1)))}>+</button>
            </div>
            <p className="product-quantity-validation" id={errorId} role={quantityError ? 'alert' : 'status'}>
                {quantityError || `Choose a whole number from 1 to ${maximum} ${unit}.`}
            </p>
            <div className="product-quantity-total">
                <span>Item subtotal</span>
                <strong>{total === null ? '—' : pesoPrice.format(total)}</strong>
            </div>
            <button className="product-quantity-confirm" type="button" disabled={busy || Boolean(quantityError) || maximum < 1} onClick={() => void confirmPurchase()}>
                {busy ? 'Please wait…' : mode === 'cart' ? 'Add selected quantity to cart' : `Continue to checkout · ${total === null ? '—' : pesoPrice.format(total)}`}
            </button>
            {!canPurchase && <p className="product-quantity-sign-in">Sign in to continue. Your selected listing and quantity will stay open.</p>}
        </section>
    </div>;
}

export function ProductBrowsePage({ listingId, listings, isMarketplaceContext, canPurchase, cartCount, unreadChatCount, unreadNotificationCount, activeTab, hasMore, loadingMore, marketplaceLoading, onBack, onOpenDetails, onOpenSeller, onOpenCart, onOpenNotifications, onNavigateTab, onNavigateMarketplaceView, onSignIn, onChat, onLoadMore, onAddToCart, onBuyNow, onRequireLogin, onManageAddresses, onError }: {
    listingId: number;
    listings: Listing[];
    isMarketplaceContext: boolean;
    canPurchase: boolean;
    cartCount: number;
    unreadChatCount: number;
    unreadNotificationCount: number;
    activeTab: BrowseBuyerTab;
    hasMore: boolean;
    loadingMore: boolean;
    marketplaceLoading: boolean;
    onBack: () => void;
    onOpenDetails: (listingId: number) => void;
    onOpenSeller: (sellerId: number) => void;
    onOpenCart: () => void;
    onOpenNotifications: () => void;
    onNavigateTab: (tab: BrowseBuyerTab) => void;
    onNavigateMarketplaceView: (view: 'all' | 'top' | 'promotions' | 'newest') => void;
    onSignIn: () => void;
    onChat: (listing: Listing) => void;
    onLoadMore: () => void;
    onAddToCart: (listingId: number, quantity: number) => Promise<boolean>;
    onBuyNow: (listingId: number, quantity: number) => Promise<string | null>;
    onRequireLogin: () => void;
    onManageAddresses: () => void;
    onError: (message: string) => void;
}) {
    const [fetchedListing, setFetchedListing] = React.useState<Listing | null>(null);
    const [fetchedRelated, setFetchedRelated] = React.useState<Listing[]>([]);
    const [fetchError, setFetchError] = React.useState('');
    const [purchaseSelection, setPurchaseSelection] = React.useState<{ listing: Listing; mode: 'cart' | 'buy' } | null>(null);
    const requestId = React.useRef(0);
    const uniqueListings = React.useMemo(() => {
        const seen = new Set<number>();
        return listings.filter((listing) => {
            if (seen.has(listing.id)) return false;
            seen.add(listing.id);
            return true;
        });
    }, [listings]);
    const listingInContext = uniqueListings.find((listing) => listing.id === listingId) ?? null;
    const currentListing = listingInContext ?? (fetchedListing?.id === listingId ? fetchedListing : null);
    const secondaryListings = uniqueListings.length ? uniqueListings : fetchedRelated;
    const feedListings = React.useMemo(() => {
        if (!currentListing) return [];
        const seen = new Set<number>();
        return [currentListing, ...secondaryListings].filter((listing) => {
            if (seen.has(listing.id)) return false;
            seen.add(listing.id);
            return true;
        });
    }, [currentListing, secondaryListings]);

    React.useEffect(() => {
        if (listingInContext) {
            setFetchedListing(null);
            setFetchedRelated([]);
            setFetchError('');
            return undefined;
        }
        let active = true;
        const request = ++requestId.current;
        setFetchedListing(null);
        setFetchedRelated([]);
        setFetchError('');
        api.get<{ listing: Listing; related?: Listing[] }>(`/api/listings/${listingId}`)
            .then(({ data }) => {
                if (active && request === requestId.current) {
                    setFetchedListing(data.listing);
                    setFetchedRelated(data.related ?? []);
                }
            })
            .catch((requestError: any) => {
                if (!active || request !== requestId.current) return;
                const message = requestError.userMessage ?? 'This listing could not be loaded.';
                setFetchError(message);
                onError(message);
            });
        return () => {
            active = false;
            requestId.current += 1;
        };
    }, [listingId, listingInContext, onError]);

    const delivery = useListingDeliveryEstimates({
        listingIds: feedListings.slice(0, 80).map((listing) => listing.id),
        enabled: canPurchase,
    });

    const navigationItems: { id: BrowseBuyerTab; label: string }[] = [
        { id: 'home', label: 'Home' },
        { id: 'promotions', label: 'Promotions' },
        { id: 'chats', label: 'Chats' },
        { id: 'notifications', label: 'Notification' },
        { id: 'profile', label: 'Profile' },
    ];

    return <main className="product-browse-page" aria-label="Browse livestock listings">
        <header className="site-header product-browse-header">
            <a className="brand product-browse-brand" href="#marketplace" onClick={(event) => { event.preventDefault(); onBack(); }} aria-label="Back to previous page">
                <svg aria-hidden="true" viewBox="0 0 32 32" fill="none"><path d="M25.8 4.7C14 4.8 6.4 9.2 5.1 17.1c-.8 4.6 2 8.6 6.4 9.1C21 27.3 27.8 17.7 25.8 4.7Z" fill="currentColor"/><path d="M8 24c4.2-5.3 8.8-9.2 14.2-12.1" stroke="#f5f3ec" strokeWidth="1.5" strokeLinecap="round"/></svg>
                <span className="brand-wordmark">FARM<span>GATE</span></span>
            </a>
            <div className="header-actions">
                <div className="header-meta" aria-label="Location: Bongabong, Oriental Mindoro">
                    <svg className="header-location-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
                    <span className="header-location-copy">Bongabong, Oriental Mindoro</span>
                    <svg className="header-location-chevron" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m4 6 4 4 4-4" /></svg>
                    {canPurchase && <><span className="header-divider" /><span className="header-role">BUYER</span></>}
                </div>
                <div className="header-actions-controls">
                    {canPurchase ? <>
                        <button className="buyer-cart-toggle" type="button" aria-label={`Open shopping cart${cartCount ? ` with ${cartCount} units of livestock` : ''}`} onClick={onOpenCart}>
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1" /><circle cx="19" cy="21" r="1" /><path d="M1 2h3l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L22 7H5" /></svg>
                            {cartCount > 0 && <b>{cartCount > 99 ? '99+' : cartCount}</b>}
                        </button>
                        <button className={`mobile-notification-toggle${activeTab === 'notifications' ? ' active' : ''}`} type="button" aria-current={activeTab === 'notifications' ? 'page' : undefined} aria-label={unreadNotificationCount > 0 ? `Open notifications, ${navigationBadgeLabel(unreadNotificationCount, 'unread notification', 'unread notifications')}` : 'Open notifications'} onClick={onOpenNotifications}>
                            <BrowseHeaderIcon name="notifications" />
                            <NavigationBadge count={unreadNotificationCount} />
                        </button>
                    </> : <button className="header-auth" type="button" onClick={onSignIn}>Log in <span>↗</span></button>}
                </div>
            </div>
            {canPurchase ? <nav className="buyer-main-nav" aria-label="Buyer navigation">
                {navigationItems.map((item) => {
                    const badgeCount = item.id === 'notifications' ? unreadNotificationCount : item.id === 'chats' ? unreadChatCount : 0;
                    const badgeLabel = badgeCount > 0
                        ? item.id === 'chats'
                            ? navigationBadgeLabel(badgeCount, 'unread message', 'unread messages')
                            : navigationBadgeLabel(badgeCount, 'unread notification', 'unread notifications')
                        : '';
                    return <button type="button" key={item.id} className={activeTab === item.id ? 'active' : ''} aria-current={activeTab === item.id ? 'page' : undefined} aria-label={badgeLabel ? `${item.label}, ${badgeLabel}` : item.label} title={badgeLabel ? `${item.label}, ${badgeLabel}` : item.label} onClick={() => onNavigateTab(item.id)}>
                        <BrowseHeaderIcon name={item.id} />
                        <span className="buyer-nav-label">{item.label}</span>
                        <NavigationBadge count={badgeCount} />
                    </button>;
                })}
            </nav> : <nav className="quick-promo-nav" aria-label="Marketplace shortcuts">
                <a href="#top-products" onClick={(event) => { event.preventDefault(); onNavigateMarketplaceView('top'); }}><span className="quick-promo-icon"><BrowseHeaderIcon name="top" /></span><span>Top Livestock</span></a>
                <a href="#promotions" onClick={(event) => { event.preventDefault(); onNavigateMarketplaceView('promotions'); }}><span className="quick-promo-icon"><BrowseHeaderIcon name="promotion" /></span><span>Promotions</span></a>
                <a href="#chats" onClick={(event) => { event.preventDefault(); onNavigateTab('chats'); }}><span className="quick-promo-icon"><BrowseHeaderIcon name="chats" /></span><span>Chats</span></a>
                <a href="#new-products" onClick={(event) => { event.preventDefault(); onNavigateMarketplaceView('newest'); }}><span className="quick-promo-icon"><BrowseHeaderIcon name="fresh" /></span><span>Fresh Arrivals</span></a>
            </nav>}
        </header>
        <div className="product-browse-content">
            {feedListings.length > 0
                ? <div className="product-browse-feed">
                    {feedListings.map((listing, index) => <ProductBrowseCard
                        key={listing.id}
                        listing={listing}
                        prioritizeFirstImage={index === 0}
                        estimate={delivery.estimates[listing.id]}
                        destinationLabel={delivery.destinationLabel}
                        addressLoading={delivery.addressLoading}
                        estimateLoading={delivery.estimateLoading}
                        deliveryError={delivery.error}
                        canEstimateDelivery={canPurchase}
                        onManageAddress={onManageAddresses}
                        onRetryEstimate={delivery.retry}
                        onOpenDetails={onOpenDetails}
                        onOpenSeller={onOpenSeller}
                        onChat={(selectedListing) => {
                            if (!canPurchase) {
                                onRequireLogin();
                                return;
                            }
                            onChat(selectedListing);
                        }}
                        onAdd={(selectedListing) => {
                            if (!canPurchase) {
                                onRequireLogin();
                                return;
                            }
                            setPurchaseSelection({ listing: selectedListing, mode: 'cart' });
                        }}
                        onBuy={(selectedListing) => {
                            if (!canPurchase) {
                                onRequireLogin();
                                return;
                            }
                            setPurchaseSelection({ listing: selectedListing, mode: 'buy' });
                        }}
                    />)}
                </div>
                : marketplaceLoading || !fetchError
                    ? <p className="product-browse-state" role="status">Loading this listing…</p>
                    : <div className="product-browse-state product-browse-error" role="alert">
                        <strong>Listing unavailable</strong>
                        <p>{fetchError}</p>
                        <button type="button" onClick={onBack}>Back to livestock</button>
                    </div>}
            {feedListings.length > 0 && isMarketplaceContext && hasMore && <div className="product-browse-load-more">
                <button type="button" disabled={loadingMore} aria-busy={loadingMore} onClick={onLoadMore}>
                    {loadingMore ? 'Loading more livestock…' : 'Load more livestock'}
                </button>
            </div>}
            <MobileBottomNavigation className="mobile-marketplace-nav" navigationLabel="Mobile marketplace navigation">
                <button type="button" className={activeTab === 'home' ? 'active' : ''} aria-current={activeTab === 'home' ? 'page' : undefined} onClick={() => canPurchase ? onNavigateTab('home') : onNavigateMarketplaceView('all')}>
                    <BrowseHeaderIcon name="home" />
                    <span>Home</span>
                </button>
                <button type="button" className={activeTab === 'promotions' ? 'active' : ''} aria-current={activeTab === 'promotions' ? 'page' : undefined} onClick={() => canPurchase ? onNavigateTab('promotions') : onNavigateMarketplaceView('promotions')}>
                    <BrowseHeaderIcon name="promotions" />
                    <span>Promotions</span>
                </button>
                <button type="button" className={activeTab === 'chats' ? 'active' : ''} aria-current={activeTab === 'chats' ? 'page' : undefined} aria-label={unreadChatCount > 0 ? `Chats, ${navigationBadgeLabel(unreadChatCount, 'unread message', 'unread messages')}` : 'Chats'} onClick={() => onNavigateTab('chats')}>
                    <BrowseHeaderIcon name="chats" />
                    <span>Chats</span>
                    <NavigationBadge count={unreadChatCount} />
                </button>
                <button type="button" className={activeTab === 'profile' ? 'active' : ''} aria-current={activeTab === 'profile' ? 'page' : undefined} onClick={() => canPurchase ? onNavigateTab('profile') : onSignIn()}>
                    <BrowseHeaderIcon name="profile" />
                    <span>Account</span>
                </button>
            </MobileBottomNavigation>
        </div>
        {purchaseSelection && <ProductPurchaseSheet
            listing={purchaseSelection.listing}
            mode={purchaseSelection.mode}
            canPurchase={canPurchase}
            onRequireLogin={onRequireLogin}
            onClose={() => setPurchaseSelection(null)}
            onAddToCart={onAddToCart}
            onBuyNow={onBuyNow}
            onError={onError}
        />}
    </main>;
}
