import React from 'react';
import type { Listing } from '../types';
import type { ListingDeliveryEstimate } from '../hooks/useListingDeliveryEstimates';

type ListingInsightsData = Pick<Listing,
    'name'
    | 'completed_orders_count'
    | 'rating_average'
    | 'review_count'
    | 'public_pickup_location'
>;

function publicPickupLabel(listing: ListingInsightsData): string | null {
    const location = listing.public_pickup_location;
    if (!location) return null;
    return [location.barangay, location.city_municipality, location.province]
        .filter((part): part is string => Boolean(part?.trim()))
        .join(', ');
}

export function ListingCardInsights({ listing, showTrustStats = true, canEstimateDelivery = false, estimate, destinationLabel, addressLoading = false, estimateLoading = false, error = '', onManageAddress, onRetry }: {
    listing: ListingInsightsData;
    showTrustStats?: boolean;
    canEstimateDelivery?: boolean;
    estimate?: ListingDeliveryEstimate | null;
    destinationLabel?: string | null;
    addressLoading?: boolean;
    estimateLoading?: boolean;
    error?: string;
    onManageAddress?: () => void;
    onRetry?: () => void;
}) {
    const [routeExpanded, setRouteExpanded] = React.useState(false);
    const routeDetailsId = React.useId();
    const completedOrders = Math.max(0, Number(listing.completed_orders_count ?? 0));
    const reviewCount = Math.max(0, Number(listing.review_count ?? 0));
    const average = reviewCount > 0 ? Number(listing.rating_average ?? 0) : 0;
    const pickupLabel = publicPickupLabel(listing);
    const distanceKm = estimate ? Number(estimate.distance_km) : 0;
    const distanceLabel = Number.isFinite(distanceKm)
        ? distanceKm.toLocaleString('en-PH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
        : '—';
    const travelMinutes = estimate ? Math.max(0, Math.round(Number(estimate.travel_minutes))) : 0;
    const travelTimeLabel = travelMinutes > 0 ? `~${travelMinutes} min` : 'Under 1 min';

    return <section className="listing-card-insights" aria-label={`${listing.name} buyer information`}>
        {showTrustStats && <div className="listing-card-trust-stats">
            <p className="listing-card-rating" aria-label={`${reviewCount > 0 ? average.toFixed(1) : '0'} rating, ${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'}`}>
                <span aria-hidden="true">☆</span>
                <strong>{reviewCount > 0 ? average.toFixed(1) : '0'}</strong>
                <span className="listing-card-review-count">({reviewCount} {reviewCount === 1 ? 'review' : 'reviews'})</span>
            </p>
            <p className="listing-card-orders" aria-label={`${completedOrders} completed ${completedOrders === 1 ? 'order' : 'orders'}`}>
                <span className="listing-card-trust-separator" aria-hidden="true">·</span>
                <strong>{completedOrders}</strong> {completedOrders === 1 ? 'order' : 'orders'}
            </p>
        </div>}
        {pickupLabel && <p className="listing-card-pickup"><strong>Pickup area</strong> {pickupLabel}</p>}
        {canEstimateDelivery && <div className="listing-card-delivery">
            {addressLoading
                ? <p role="status">Loading your default delivery address…</p>
                : error
                    ? <div role="alert"><p>{error}</p>{onRetry && <button type="button" onClick={onRetry}>Retry estimate</button>}</div>
                    : !destinationLabel
                        ? <button type="button" onClick={onManageAddress}>Set a delivery address</button>
                        : estimateLoading
                            ? <p role="status">Calculating road travel estimate…</p>
                            : estimate
                                ? <div className="listing-card-delivery-route">
                                    <button
                                        type="button"
                                        className="listing-card-delivery-heading"
                                        aria-expanded={routeExpanded}
                                        aria-controls={routeDetailsId}
                                        onClick={() => setRouteExpanded((expanded) => !expanded)}
                                    >
                                        <span className="listing-card-delivery-title">
                                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                                <path d="M3 6.5h11.5v11H3zM14.5 10h3.7l2.8 3.1v4.4h-6.5z" />
                                                <circle cx="7.5" cy="18" r="1.8" />
                                                <circle cx="18" cy="18" r="1.8" />
                                            </svg>
                                            <strong>Estimated delivery</strong>
                                        </span>
                                        <strong className="listing-card-delivery-time">{travelTimeLabel}</strong>
                                        <svg className="listing-card-delivery-chevron" viewBox="0 0 24 24" aria-hidden="true">
                                            <path d="m6 9 6 6 6-6" />
                                        </svg>
                                    </button>
                                    <div
                                        id={routeDetailsId}
                                        className={`listing-card-delivery-details${routeExpanded ? ' is-expanded' : ''}`}
                                        aria-hidden={!routeExpanded}
                                    >
                                        <div className="listing-card-delivery-details-inner">
                                            <div className="listing-card-route-track" aria-hidden="true">
                                                <span className="listing-card-route-start" />
                                                <span className="listing-card-route-distance">{distanceLabel} km</span>
                                                <span className="listing-card-route-end" />
                                            </div>
                                            <div className="listing-card-route-endpoints">
                                                <div>
                                                    <span>Pickup</span>
                                                    <strong>Seller's farm</strong>
                                                </div>
                                                <div>
                                                    <span>Drop-off</span>
                                                    <strong>Your address</strong>
                                                </div>
                                            </div>
                                            <small className="listing-card-delivery-disclaimer">Travel-time estimate only; preparation and rider availability vary.</small>
                                        </div>
                                    </div>
                                </div>
                                : <p>Road estimate unavailable for this pickup area.</p>}
        </div>}
    </section>;
}
