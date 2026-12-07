import React from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { FarmgateMapWorkspace } from '../../shared/components/FarmgateMapChrome';
import { addRoadTrail, createFarmgateMapMarker, createFarmgateMapTooltip, farmgateMapFitBoundsOptions, fetchRoadRoute, formatRoadDistance, formatRoadDuration, observeFarmgateMapResize, type MapPoint, type RoadRoute } from '../../shared/maps';

type OrderRouteMapProps = {
    sellerName: string;
    buyerName: string;
    sellerLatitude: number | string | null;
    sellerLongitude: number | string | null;
    buyerLatitude: number | string | null;
    buyerLongitude: number | string | null;
    sellerAddress?: string | null;
    buyerAddress?: string | null;
    deliveryMethod?: string | null;
    riderLatitude?: number | string | null;
    riderLongitude?: number | string | null;
    riderName?: string;
    riderLocationUpdatedAt?: string | null;
};

type Coordinate = [number, number];

function coordinate(latitude: number | string | null, longitude: number | string | null): Coordinate | null {
    if (latitude === null || longitude === null) return null;
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return [lat, lng];
}

function mapTooltip(permanent: boolean) {
    return {
        className: 'farmgate-map-tooltip',
        direction: permanent ? 'top' as const : 'auto' as const,
        offset: L.point(0, -12),
        permanent,
        opacity: 1,
    };
}

function formatLocationUpdate(timestamp: string | null | undefined): { label: string; stale: boolean } | null {
    if (!timestamp) return null;
    const updatedAt = new Date(timestamp);
    if (!Number.isFinite(updatedAt.getTime())) return null;
    return {
        label: updatedAt.toLocaleString(),
        stale: Date.now() - updatedAt.getTime() > 5 * 60 * 1000,
    };
}

export function OrderRouteMap({
    sellerName,
    buyerName,
    sellerLatitude,
    sellerLongitude,
    buyerLatitude,
    buyerLongitude,
    sellerAddress,
    buyerAddress,
    deliveryMethod = 'STANDARD_DELIVERY',
    riderLatitude,
    riderLongitude,
    riderName = 'Rider',
    riderLocationUpdatedAt,
}: OrderRouteMapProps) {
    const containerRef = React.useRef<HTMLDivElement>(null);
    const mapRef = React.useRef<L.Map | null>(null);
    const routeBoundsRef = React.useRef<L.LatLngBounds | null>(null);
    const fallbackRouteRef = React.useRef<L.Polyline | null>(null);
    const routeLayerRef = React.useRef<L.LayerGroup | null>(null);
    const riderMarkerRef = React.useRef<L.Marker | null>(null);
    const sellerPoint = coordinate(sellerLatitude, sellerLongitude);
    const buyerPoint = coordinate(buyerLatitude, buyerLongitude);
    const riderPoint = coordinate(riderLatitude ?? null, riderLongitude ?? null);
    const mapId = React.useId();
    const [route, setRoute] = React.useState<RoadRoute | null>(null);
    const [routeLoading, setRouteLoading] = React.useState(true);
    const [routeError, setRouteError] = React.useState('');
    const mapSubtitle = deliveryMethod === 'SELLER_DELIVERY'
        ? 'Seller delivery · Pickup to drop-off'
        : 'Rider delivery · Pickup to drop-off';
    const riderUpdate = formatLocationUpdate(riderLocationUpdatedAt);
    const riderLocationMessage = !riderPoint
        ? 'Rider location is currently unavailable.'
        : !riderUpdate
            ? 'Rider location is available; its update time is unavailable.'
            : riderUpdate.stale
                ? `Rider location is stale · last updated ${riderUpdate.label}`
                : `Rider location updated ${riderUpdate.label}`;

    React.useEffect(() => {
        if (!containerRef.current || !sellerPoint || !buyerPoint) return undefined;

        const sellerLatLng = L.latLng(sellerPoint);
        const buyerLatLng = L.latLng(buyerPoint);
        const map = L.map(containerRef.current, { scrollWheelZoom: false, zoomControl: false, keyboard: true });
        mapRef.current = map;
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 19,
        }).addTo(map);

        const bounds = L.latLngBounds([sellerLatLng, buyerLatLng]);
        routeBoundsRef.current = bounds;
        map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15 });

        const showPermanentLabels = window.matchMedia('(min-width: 761px)').matches;
        L.marker(sellerLatLng, { icon: createFarmgateMapMarker('pickup') })
            .addTo(map)
            .bindTooltip(
                createFarmgateMapTooltip('PICKUP LOCATION', "Seller's farm", [sellerName, sellerAddress].filter(Boolean).join(' · ')),
                mapTooltip(showPermanentLabels),
            );
        L.marker(buyerLatLng, { icon: createFarmgateMapMarker('dropoff') })
            .addTo(map)
            .bindTooltip(
                createFarmgateMapTooltip('DROP-OFF LOCATION', 'Delivery address', [buyerName, buyerAddress].filter(Boolean).join(' · ')),
                mapTooltip(showPermanentLabels),
            );

        const fallbackRoute = L.polyline([sellerLatLng, buyerLatLng], {
            color: '#819187',
            dashArray: '6 8',
            weight: 4,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false,
        }).addTo(map);
        fallbackRouteRef.current = fallbackRoute;
        routeLayerRef.current = null;
        const stopObserving = observeFarmgateMapResize(map, containerRef.current);
        const frame = window.requestAnimationFrame(() => map.invalidateSize({ pan: false }));

        return () => {
            window.cancelAnimationFrame(frame);
            stopObserving();
            map.remove();
            mapRef.current = null;
            routeBoundsRef.current = null;
            fallbackRouteRef.current = null;
            routeLayerRef.current = null;
            riderMarkerRef.current = null;
        };
    }, [buyerAddress, buyerName, buyerPoint?.[0], buyerPoint?.[1], sellerAddress, sellerName, sellerPoint?.[0], sellerPoint?.[1]]);

    React.useEffect(() => {
        if (!sellerPoint || !buyerPoint) return undefined;
        const map = mapRef.current;
        if (!map) return undefined;

        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 12_000);
        let active = true;
        setRouteLoading(true);
        setRoute(null);
        setRouteError('');

        fetchRoadRoute([sellerPoint, buyerPoint], controller.signal).then((roadRoute) => {
            if (!active) return;
            fallbackRouteRef.current?.remove();
            fallbackRouteRef.current = null;
            routeLayerRef.current?.remove();
            routeLayerRef.current = addRoadTrail(roadRoute.points).addTo(map);
            routeBoundsRef.current = L.latLngBounds(roadRoute.points);
            setRoute(roadRoute);
            map.fitBounds(routeBoundsRef.current, farmgateMapFitBoundsOptions(map, 16));
        }).catch(() => {
            if (active) setRouteError('Road route currently unavailable. The dashed line shows an approximate direct path.');
        }).finally(() => {
            window.clearTimeout(timeout);
            if (active) setRouteLoading(false);
        });

        return () => {
            active = false;
            controller.abort();
            window.clearTimeout(timeout);
        };
    }, [buyerPoint?.[0], buyerPoint?.[1], sellerPoint?.[0], sellerPoint?.[1]]);

    React.useEffect(() => {
        const map = mapRef.current;
        if (!map || !riderPoint || deliveryMethod !== 'STANDARD_DELIVERY') {
            riderMarkerRef.current?.remove();
            riderMarkerRef.current = null;
            return;
        }

        const tooltipOptions = mapTooltip(window.matchMedia('(min-width: 761px)').matches);
        if (riderMarkerRef.current) {
            riderMarkerRef.current.setLatLng(riderPoint);
            riderMarkerRef.current.setTooltipContent(createFarmgateMapTooltip('RIDER LOCATION', riderName, riderUpdate?.label));
            return;
        }
        riderMarkerRef.current = L.marker(riderPoint, { icon: createFarmgateMapMarker('rider') })
            .addTo(map)
            .bindTooltip(createFarmgateMapTooltip('RIDER LOCATION', riderName, riderUpdate?.label), tooltipOptions);
    }, [deliveryMethod, riderName, riderPoint?.[0], riderPoint?.[1], riderUpdate?.label]);

    function fitRoute() {
        const map = mapRef.current;
        const bounds = routeBoundsRef.current;
        if (map && bounds?.isValid()) map.fitBounds(bounds, farmgateMapFitBoundsOptions(map, 16));
    }

    const directionsUrl = sellerPoint && buyerPoint
        ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${sellerPoint[0]},${sellerPoint[1]};${buyerPoint[0]},${buyerPoint[1]}`
        : null;

    return <FarmgateMapWorkspace
        title="Delivery route"
        subtitle={mapSubtitle}
        mapId={mapId}
        mapRef={mapRef}
        onFit={fitRoute}
        fitLabel="Fit route in map"
        hasMap={Boolean(sellerPoint && buyerPoint)}
        sidebar={<>
            <div className="farmgate-map-legend" aria-label="Map legend">
                <span><i className="farmgate-map-legend-dot is-pickup" aria-hidden="true" />Pickup</span>
                <span><i className="farmgate-map-legend-dot is-dropoff" aria-hidden="true" />Drop-off</span>
                {deliveryMethod === 'STANDARD_DELIVERY' && riderPoint && <span><i className="farmgate-map-legend-dot is-rider" aria-hidden="true" />Rider</span>}
                <span><i className="farmgate-map-legend-route" aria-hidden="true" />Road route</span>
            </div>
            {routeLoading && <p className="buyer-order-route-help" role="status">Loading road route…</p>}
            {routeError && <p className="buyer-order-route-help farmgate-map-notice" role="status">{routeError}</p>}
            {route && <div className="farmgate-route-stats" aria-label="Road route estimates">
                <div><small>Road distance</small><strong>{formatRoadDistance(route.distanceMeters)}</strong></div>
                <div><small>Estimated road time</small><strong>{formatRoadDuration(route.durationSeconds)}</strong></div>
            </div>}
            <div className="farmgate-route-summary" aria-label="Pickup and drop-off locations">
                <div className="farmgate-route-stop is-pickup">
                    <span className="farmgate-route-stop-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-8h6v8" /></svg></span>
                    <span><small>Pickup location</small><strong>Seller's farm</strong><span>{[sellerName, sellerAddress].filter(Boolean).join(' · ') || 'Seller pickup address unavailable'}</span></span>
                </div>
                <span className="farmgate-route-connector" aria-hidden="true" />
                <div className="farmgate-route-stop is-dropoff">
                    <span className="farmgate-route-stop-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg></span>
                    <span><small>Drop-off location</small><strong>{buyerName}</strong><span>{buyerAddress || 'Buyer delivery address unavailable'}</span></span>
                </div>
            </div>
            {deliveryMethod === 'STANDARD_DELIVERY' && <p className={`farmgate-map-rider-status${riderUpdate?.stale ? ' is-stale' : ''}`} role="status">{riderLocationMessage}</p>}
            {directionsUrl && <a className="buyer-order-route-directions" href={directionsUrl} target="_blank" rel="noopener noreferrer">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 19 21l-7-5-7 5zM12 3v13" /></svg>
                Open directions
            </a>}
        </>}
    >
        {sellerPoint && buyerPoint
            ? <div id={`${mapId}-canvas`} className="buyer-order-route-map-canvas farmgate-map-canvas" ref={containerRef} role="region" aria-label={`Map showing pickup for ${sellerName} and delivery to ${buyerName}`} />
            : <div className="farmgate-map-unavailable" role="region" aria-label="Delivery map location status"><p className="buyer-order-route-help" role="status">
            {!sellerPoint && !buyerPoint
                ? 'A route needs valid pickup and drop-off locations.'
                : !sellerPoint
                    ? 'Seller pickup location is currently unavailable.'
                    : 'Buyer drop-off location is currently unavailable.'}
        </p></div>}
    </FarmgateMapWorkspace>;
}
