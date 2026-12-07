import React from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { FarmgateMapWorkspace } from '../../shared/components/FarmgateMapChrome';
import { createFarmgateMapMarker, createFarmgateMapTooltip, observeFarmgateMapResize } from '../../shared/maps';

type OrderPickupMapProps = {
    sellerName: string;
    latitude: number | string | null;
    longitude: number | string | null;
    address?: string | null;
    instructions?: string | null;
};

function coordinate(latitude: number | string | null, longitude: number | string | null): L.LatLngTuple | null {
    if (latitude === null || longitude === null) return null;
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return [lat, lng];
}

export function OrderPickupMap({ sellerName, latitude, longitude, address, instructions }: OrderPickupMapProps) {
    const containerRef = React.useRef<HTMLDivElement>(null);
    const mapRef = React.useRef<L.Map | null>(null);
    const point = coordinate(latitude, longitude);
    const mapId = React.useId();

    React.useEffect(() => {
        if (!containerRef.current || !point) return undefined;
        const map = L.map(containerRef.current, { scrollWheelZoom: false, zoomControl: false, keyboard: true }).setView(point, 15);
        mapRef.current = map;
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 19,
        }).addTo(map);
        L.marker(point, { icon: createFarmgateMapMarker('pickup') })
            .addTo(map)
            .bindTooltip(
                createFarmgateMapTooltip('PICKUP LOCATION', "Seller's farm", [sellerName, address].filter(Boolean).join(' · ')),
                { className: 'farmgate-map-tooltip', direction: window.matchMedia('(min-width: 761px)').matches ? 'top' : 'auto', offset: L.point(0, -12), permanent: window.matchMedia('(min-width: 761px)').matches },
            );
        const stopObserving = observeFarmgateMapResize(map, containerRef.current);
        const frame = window.requestAnimationFrame(() => map.invalidateSize({ pan: false }));

        return () => {
            window.cancelAnimationFrame(frame);
            stopObserving();
            map.remove();
            mapRef.current = null;
        };
    }, [address, point?.[0], point?.[1], sellerName]);

    function recenterMap() {
        if (point) mapRef.current?.setView(point, Math.max(mapRef.current.getZoom(), 15));
    }

    const directionsUrl = point
        ? `https://www.openstreetmap.org/?mlat=${point[0]}&mlon=${point[1]}#map=16/${point[0]}/${point[1]}`
        : null;

    return <FarmgateMapWorkspace
        title="Seller pickup location"
        subtitle="Self pick-up · Seller's farm"
        mapId={mapId}
        mapRef={mapRef}
        onFit={recenterMap}
        fitLabel="Recenter on seller pickup"
        hasMap={Boolean(point)}
        sidebar={<>
            <div className="farmgate-route-summary is-single-stop" aria-label="Pickup location">
                <div className="farmgate-route-stop is-pickup">
                    <span className="farmgate-route-stop-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-8h6v8" /></svg></span>
                    <span><small>Pickup location</small><strong>{sellerName}</strong><span>{address || 'Seller pickup address unavailable'}</span></span>
                </div>
            </div>
            {directionsUrl && <a className="buyer-order-route-directions" href={directionsUrl} target="_blank" rel="noopener noreferrer">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 19 21l-7-5-7 5zM12 3v13" /></svg>
                Open pickup directions
            </a>}
            {instructions && <p className="buyer-order-route-help"><strong>Pickup instructions:</strong> {instructions}</p>}
        </>}
    >
        {point
            ? <div id={`${mapId}-canvas`} className="buyer-order-route-map-canvas farmgate-map-canvas" ref={containerRef} role="region" aria-label={`Seller pickup map for ${sellerName}`} />
            : <div className="farmgate-map-unavailable" role="region" aria-label="Seller pickup location status"><p className="buyer-order-route-help" role="status">Seller pickup location is currently unavailable.</p></div>}
    </FarmgateMapWorkspace>;
}
