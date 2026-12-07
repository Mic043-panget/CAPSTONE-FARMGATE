import React from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { FarmgateMapWorkspace } from './FarmgateMapChrome';
import { createFarmgateMapMarker, createFarmgateMapTooltip, observeFarmgateMapResize } from '../maps';

type LocationMapProps = {
    latitude: number;
    longitude: number;
    onChange: (latitude: number, longitude: number) => void;
    tooltip?: string;
    showAutoPin?: boolean;
    addressSearch?: {
        value: string;
        onChange: (value: string) => void;
        onSearch: () => void;
        searching: boolean;
    };
};

export function LocationMap({
    latitude,
    longitude,
    onChange,
    tooltip = 'Drag to your location',
    showAutoPin = false,
    addressSearch,
}: LocationMapProps) {
    const containerRef = React.useRef<HTMLDivElement>(null);
    const mapRef = React.useRef<L.Map | null>(null);
    const markerRef = React.useRef<L.Marker | null>(null);
    const onChangeRef = React.useRef(onChange);
    const [locating, setLocating] = React.useState(false);
    const [locationMessage, setLocationMessage] = React.useState('');
    const mapId = React.useId();

    React.useEffect(() => {
        onChangeRef.current = onChange;
    }, [onChange]);

    React.useEffect(() => {
        if (!containerRef.current || mapRef.current) return undefined;

        const map = L.map(containerRef.current, { scrollWheelZoom: false, zoomControl: false }).setView([latitude, longitude], 14);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 19,
        }).addTo(map);
        const marker = L.marker([latitude, longitude], {
            draggable: true,
            icon: createFarmgateMapMarker('location', 'buyer-address-marker'),
        }).addTo(map);
        marker.bindTooltip(createFarmgateMapTooltip('MAP PIN', tooltip), { className: 'farmgate-map-tooltip', direction: 'auto' });
        marker.on('dragend', () => {
            const point = marker.getLatLng();
            setLocationMessage('');
            onChangeRef.current(point.lat, point.lng);
        });
        map.on('click', (event: L.LeafletMouseEvent) => {
            marker.setLatLng(event.latlng);
            setLocationMessage('');
            onChangeRef.current(event.latlng.lat, event.latlng.lng);
        });
        mapRef.current = map;
        markerRef.current = marker;
        const stopObserving = observeFarmgateMapResize(map, containerRef.current);
        const invalidateFrame = requestAnimationFrame(() => {
            if (mapRef.current === map && containerRef.current?.isConnected) {
                map.invalidateSize();
            }
        });

        return () => {
            cancelAnimationFrame(invalidateFrame);
            stopObserving();
            map.remove();
            mapRef.current = null;
            markerRef.current = null;
        };
    }, []);

    React.useEffect(() => {
        if (!mapRef.current || !markerRef.current) return;
        const point = L.latLng(latitude, longitude);
        markerRef.current.setLatLng(point);
        mapRef.current.panTo(point);
    }, [latitude, longitude]);

    function autoPinLocation() {
        if (!navigator.geolocation) {
            setLocationMessage('Location services are not available in this browser.');
            return;
        }
        setLocating(true);
        setLocationMessage('');
        navigator.geolocation.getCurrentPosition((position) => {
            const point = L.latLng(position.coords.latitude, position.coords.longitude);
            markerRef.current?.setLatLng(point);
            mapRef.current?.setView(point, Math.max(mapRef.current.getZoom(), 15));
            onChangeRef.current(point.lat, point.lng);
            setLocationMessage('Your location was pinned.');
            setLocating(false);
        }, (error) => {
            const message = error.code === error.PERMISSION_DENIED
                ? 'Location access was denied. Allow location access in your browser settings, or move the map pin.'
                : error.code === error.POSITION_UNAVAILABLE
                    ? 'Your current location is unavailable. Try again or move the map pin.'
                    : 'Finding your location timed out. Try again or move the map pin.';
            setLocationMessage(message);
            setLocating(false);
        }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 });
    }

    function recenterMap() {
        const point = L.latLng(latitude, longitude);
        mapRef.current?.setView(point, Math.max(mapRef.current.getZoom(), 14));
    }

    return <FarmgateMapWorkspace
        title="Pin your location"
        subtitle="Choose the exact location"
        mapId={mapId}
        mapRef={mapRef}
        onFit={recenterMap}
        fitLabel="Recenter on selected location"
        onLocate={autoPinLocation}
        locating={locating}
        sidebar={<>
            {addressSearch && <form className="farmgate-map-address-search" onSubmit={(event) => { event.preventDefault(); addressSearch.onSearch(); }}>
                <label htmlFor={`${mapId}-address-search`}>Search address</label>
                <div>
                    <input id={`${mapId}-address-search`} value={addressSearch.value} onChange={(event) => addressSearch.onChange(event.target.value)} placeholder="Street or landmark" />
                    <button type="submit" disabled={addressSearch.searching}>{addressSearch.searching ? 'Searching…' : 'Search'}</button>
                </div>
            </form>}
            <p className="buyer-address-map-help">Click the map or drag the pin to set the exact location. Your changes remain in the form until you save or cancel it.</p>
            <p className="buyer-address-coordinates">{latitude.toFixed(5)}, {longitude.toFixed(5)}</p>
            {showAutoPin && <p className="buyer-address-map-help">Use the map controls to pin your current location. Location access is requested only when selected.</p>}
            {locationMessage && <p className={`buyer-address-auto-pin-message${locationMessage === 'Your location was pinned.' ? ' success' : ''}`} role={locationMessage === 'Your location was pinned.' ? 'status' : 'alert'}>{locationMessage}</p>}
        </>}
    >
        <div className="buyer-address-map farmgate-map-canvas" id={`${mapId}-canvas`} ref={containerRef} role="region" aria-label="Delivery location map" />
    </FarmgateMapWorkspace>;
}
