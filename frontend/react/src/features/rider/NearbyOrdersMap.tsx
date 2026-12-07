import React from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { FarmgateMapWorkspace } from '../../shared/components/FarmgateMapChrome';
import { addRoadTrail, createFarmgateMapMarker, createFarmgateMapTooltip, farmgateMapFitBoundsOptions, fetchRoadRoute, formatRoadDistance, formatRoadDuration, observeFarmgateMapResize, type FarmgateMapMarkerType, type MapPoint, type RoadRoute } from '../../shared/maps';

export type NearbyOrder = {
    id: number;
    distance_km: string | number;
    checkout_distance_km: string | number | null;
    checkout_distance_method: 'OSRM_ROAD_ROUTE' | 'OSRM_BARANGAY_ESTIMATE' | null;
    checkout_delivery_fee: string | number | null;
    expires_at: string | null;
    delivery: {
        id: number;
        delivery_reference: string;
        pickup_area: string;
        pickup_latitude_approximate: number | null;
        pickup_longitude_approximate: number | null;
        order: {
            id: number;
            order_reference: string;
            dropoff_area: string;
            dropoff_latitude_approximate: number | null;
            dropoff_longitude_approximate: number | null;
        };
    };
};

type NearbyOrdersMapProps = {
    offers: NearbyOrder[];
    selectedOfferId: number | null;
    riderLocation: { latitude: number; longitude: number } | null;
    onSelectOffer: (offerId: number) => void;
    onLocate?: () => void;
    locating?: boolean;
};

type Point = [number, number];

function point(latitude: number | null, longitude: number | null): Point | null {
    if (latitude === null || longitude === null || !Number.isFinite(latitude) || !Number.isFinite(longitude)
        || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        return null;
    }
    return [latitude, longitude];
}

function markerIcon(markerType: FarmgateMapMarkerType, selected = false) {
    return createFarmgateMapMarker(markerType, `rider-nearby-marker${selected ? ' is-selected' : ''}`);
}

export function NearbyOrdersMap({ offers, selectedOfferId, riderLocation, onSelectOffer, onLocate, locating = false }: NearbyOrdersMapProps) {
    const containerRef = React.useRef<HTMLDivElement>(null);
    const mapRef = React.useRef<L.Map | null>(null);
    const markersRef = React.useRef<L.LayerGroup | null>(null);
    const roadTrailRef = React.useRef<L.LayerGroup | null>(null);
    const riderMarkerRef = React.useRef<L.Marker | null>(null);
    const previousFitKeyRef = React.useRef('');
    const onSelectRef = React.useRef(onSelectOffer);
    const mapId = React.useId();
    const [routeError, setRouteError] = React.useState('');
    const [routeLoading, setRouteLoading] = React.useState(false);
    const [selectedRoute, setSelectedRoute] = React.useState<RoadRoute | null>(null);
    const riderPoint = React.useMemo(
        () => point(riderLocation?.latitude ?? null, riderLocation?.longitude ?? null),
        [riderLocation?.latitude, riderLocation?.longitude],
    );
    const offerPoints = React.useMemo(() => offers.flatMap((offer) => [
        point(offer.delivery.pickup_latitude_approximate, offer.delivery.pickup_longitude_approximate),
        point(offer.delivery.order.dropoff_latitude_approximate, offer.delivery.order.dropoff_longitude_approximate),
    ]).filter((value): value is Point => value !== null), [offers]);
    const hasPickupPoints = offers.some((offer) => point(
        offer.delivery.pickup_latitude_approximate,
        offer.delivery.pickup_longitude_approximate,
    ) !== null);
    const hasDropoffPoints = offers.some((offer) => point(
        offer.delivery.order.dropoff_latitude_approximate,
        offer.delivery.order.dropoff_longitude_approximate,
    ) !== null);
    const mapPoints = [...(riderPoint ? [riderPoint] : []), ...offerPoints];
    const hasMapPoints = mapPoints.length > 0;
    const offerGeometryKey = offers.map((offer) => [
        offer.id,
        offer.delivery.pickup_latitude_approximate,
        offer.delivery.pickup_longitude_approximate,
        offer.delivery.order.dropoff_latitude_approximate,
        offer.delivery.order.dropoff_longitude_approximate,
    ].join(':')).join('|');
    const fitKey = `${offerGeometryKey}:${selectedOfferId ?? ''}`;
    const selectedOffer = offers.find((offer) => offer.id === selectedOfferId);
    const selectedPickup = selectedOffer
        ? point(selectedOffer.delivery.pickup_latitude_approximate, selectedOffer.delivery.pickup_longitude_approximate)
        : null;
    const selectedDropoff = selectedOffer
        ? point(selectedOffer.delivery.order.dropoff_latitude_approximate, selectedOffer.delivery.order.dropoff_longitude_approximate)
        : null;
    const selectedRoutePoints: MapPoint[] = [selectedPickup, selectedDropoff].filter((value): value is Point => value !== null);
    const selectedRouteKey = JSON.stringify([selectedOfferId, selectedRoutePoints]);

    React.useEffect(() => {
        onSelectRef.current = onSelectOffer;
    }, [onSelectOffer]);

    React.useEffect(() => {
        if (!containerRef.current || mapRef.current || !hasMapPoints) return undefined;
        const map = L.map(containerRef.current, { scrollWheelZoom: false, zoomControl: false }).setView(mapPoints[0], 12);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 19,
        }).addTo(map);
        const markers = L.layerGroup().addTo(map);
        const roadTrail = L.layerGroup().addTo(map);
        mapRef.current = map;
        markersRef.current = markers;
        roadTrailRef.current = roadTrail;
        const stopObserving = observeFarmgateMapResize(map, containerRef.current);
        const frame = requestAnimationFrame(() => map.invalidateSize());

        return () => {
            cancelAnimationFrame(frame);
            stopObserving();
            map.remove();
            mapRef.current = null;
            markersRef.current = null;
            roadTrailRef.current = null;
            riderMarkerRef.current = null;
            previousFitKeyRef.current = '';
        };
    }, [hasMapPoints]);

    React.useEffect(() => {
        const map = mapRef.current;
        const markers = markersRef.current;
        if (!map || !markers || !hasMapPoints) return;

        markers.clearLayers();
        riderMarkerRef.current = null;
        const showPermanentLabels = window.matchMedia('(min-width: 761px)').matches;
        const tooltipOptions: L.TooltipOptions = {
            className: 'farmgate-map-tooltip',
            direction: showPermanentLabels ? 'top' : 'auto',
            offset: L.point(0, -12),
            permanent: showPermanentLabels,
            opacity: 1,
        };

        offers.forEach((offer) => {
            const pickup = point(
                offer.delivery.pickup_latitude_approximate,
                offer.delivery.pickup_longitude_approximate,
            );
            const dropoff = point(
                offer.delivery.order.dropoff_latitude_approximate,
                offer.delivery.order.dropoff_longitude_approximate,
            );
            const isSelected = offer.id === selectedOfferId;

            if (pickup) {
                const marker = L.marker(pickup, { icon: markerIcon('pickup', isSelected) }).addTo(markers);
                marker.bindTooltip(createFarmgateMapTooltip('PICKUP AREA', 'Pickup location', offer.delivery.order.order_reference), tooltipOptions);
                marker.on('click', () => onSelectRef.current(offer.id));
            }
            if (dropoff) {
                const marker = L.marker(dropoff, { icon: markerIcon('dropoff', isSelected) }).addTo(markers);
                marker.bindTooltip(createFarmgateMapTooltip('DROP-OFF AREA', 'Approximate delivery area', offer.delivery.order.order_reference), tooltipOptions);
                marker.on('click', () => onSelectRef.current(offer.id));
            }
        });

        if (riderPoint) {
            riderMarkerRef.current = L.marker(riderPoint, { icon: markerIcon('rider') })
                .addTo(markers)
                .bindTooltip(createFarmgateMapTooltip('RIDER LOCATION', 'Your location'), tooltipOptions);
        }
    }, [hasMapPoints, offers, riderPoint, selectedOfferId]);

    React.useEffect(() => {
        const map = mapRef.current;
        if (!map || !hasMapPoints || previousFitKeyRef.current === fitKey) return;
        previousFitKeyRef.current = fitKey;
        const pointsToFit: Point[] = selectedOfferId !== null && selectedRoutePoints.length
            ? [riderPoint, ...selectedRoutePoints].filter((value): value is Point => value !== null)
            : riderPoint && !offerPoints.length
                ? [riderPoint]
                : offerPoints;
        if (pointsToFit.length > 1) map.fitBounds(L.latLngBounds(pointsToFit), farmgateMapFitBoundsOptions(map, selectedOfferId === null ? 12 : 14));
        else if (pointsToFit.length === 1) map.setView(pointsToFit[0], 12);
    }, [fitKey, hasMapPoints, offerPoints, riderPoint, selectedOfferId, selectedRoutePoints]);

    React.useEffect(() => {
        const map = mapRef.current;
        const roadTrail = roadTrailRef.current;
        roadTrail?.clearLayers();
        if (!map || !roadTrail || selectedOfferId === null) {
            setRouteLoading(false);
            setSelectedRoute(null);
            setRouteError('');
            return undefined;
        }
        const routePoints = selectedRoutePoints;
        if (routePoints.length < 2) {
            setRouteLoading(false);
            setSelectedRoute(null);
            setRouteError('The selected order does not have valid pickup and drop-off coordinates for a road route.');
            return undefined;
        }

        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 12_000);
        let active = true;
        setRouteLoading(true);
        setSelectedRoute(null);
        setRouteError('');
        fetchRoadRoute(routePoints, controller.signal).then((route) => {
            if (!active) return;
            roadTrail.clearLayers();
            roadTrail.addLayer(addRoadTrail(route.points));
            setSelectedRoute(route);
        }).catch(() => {
            if (active) setRouteError('Road route currently unavailable for this order.');
        }).finally(() => {
            window.clearTimeout(timeout);
            if (active) setRouteLoading(false);
        });

        return () => {
            active = false;
            controller.abort();
            window.clearTimeout(timeout);
        };
    }, [selectedRouteKey]);

    function recenterMap() {
        const map = mapRef.current;
        if (!map) return;
        const selectedPoints: Point[] = selectedOfferId !== null && selectedRoutePoints.length
            ? [riderPoint, ...selectedRoutePoints].filter((value): value is Point => value !== null)
            : riderPoint && !offerPoints.length
                ? [riderPoint]
                : offerPoints;
        if (selectedPoints.length > 1) map.fitBounds(L.latLngBounds(selectedPoints), farmgateMapFitBoundsOptions(map, 14));
        else if (selectedPoints.length === 1) map.setView(selectedPoints[0], 12);
    }

    return <FarmgateMapWorkspace
        title="Nearby deliveries"
        subtitle="Approximate pickup and drop-off areas"
        mapId={mapId}
        mapRef={mapRef}
        onFit={recenterMap}
        fitLabel={selectedOfferId === null ? 'Recenter on nearby orders' : 'Fit selected delivery route'}
        onLocate={onLocate}
        locating={locating}
        hasMap={hasMapPoints}
        sidebar={<>
            <p className="rider-map-result-count">{offers.length} {offers.length === 1 ? 'order' : 'orders'} available to you</p>
            {hasMapPoints && <div className="farmgate-map-legend" aria-label="Map legend">
            {riderPoint && <span><i className="farmgate-map-legend-dot is-rider" aria-hidden="true" />Your location</span>}
            {hasPickupPoints && <span><i className="farmgate-map-legend-dot is-pickup" aria-hidden="true" />Pickup</span>}
            {hasDropoffPoints && <span><i className="farmgate-map-legend-dot is-dropoff" aria-hidden="true" />Drop-off</span>}
            {selectedOfferId !== null && !routeError && <span><i className="farmgate-map-legend-route" aria-hidden="true" />Road route</span>}
            </div>}
            {routeLoading && <p className="buyer-order-route-help" role="status">Calculating selected road route…</p>}
            {selectedRoute && <div className="farmgate-route-stats" aria-label="Selected order road route estimates">
            <div><small>Selected road distance</small><strong>{formatRoadDistance(selectedRoute.distanceMeters)}</strong></div>
            <div><small>Estimated road time</small><strong>{formatRoadDuration(selectedRoute.durationSeconds)}</strong></div>
            </div>}
            {routeError && <p className="buyer-order-route-help farmgate-map-notice" role="status">{routeError}</p>}
            {hasMapPoints ? <div className="rider-nearby-expanded-list" aria-label="Nearby order locations">
                {offers.map((offer) => {
                    const selected = offer.id === selectedOfferId;
                    return <button type="button" className={`rider-nearby-expanded-offer${selected ? ' is-selected' : ''}`} key={offer.id} aria-pressed={selected} onClick={() => onSelectOffer(offer.id)}>
                        <strong>{offer.delivery.delivery_reference} · Order {offer.delivery.order.order_reference}</strong>
                        <span>Pickup: {offer.delivery.pickup_area}</span>
                        <span>Approximate drop-off: {offer.delivery.order.dropoff_area}</span>
                        <small>{Number(offer.distance_km).toFixed(1)} km direct from rider at offer time</small>
                    </button>;
                })}
            </div> : <div className="rider-nearby-map-empty">
                <strong>Map location unavailable</strong>
                <span>Share your location or wait for an order with available map coordinates.</span>
            </div>}
        </>}
    >
        {hasMapPoints
            ? <div
                className="rider-nearby-map farmgate-map-canvas"
                id={`${mapId}-canvas`}
                ref={containerRef}
                role="region"
                aria-label="Map of nearby delivery requests"
            />
            : <div className="rider-nearby-map rider-nearby-map-empty" role="region" aria-label="Map of nearby delivery requests">
                <strong>Map location unavailable</strong>
                <span>Share your location or wait for an order with available map coordinates.</span>
            </div>}
    </FarmgateMapWorkspace>;
}
