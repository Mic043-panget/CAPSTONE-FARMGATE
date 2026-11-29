import React from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

type LocationMapProps = {
    latitude: number;
    longitude: number;
    onChange: (latitude: number, longitude: number) => void;
    tooltip?: string;
    showAutoPin?: boolean;
};

export function LocationMap({ latitude, longitude, onChange, tooltip = 'Drag to your location', showAutoPin = false }: LocationMapProps) {
    const containerRef = React.useRef<HTMLDivElement>(null);
    const mapRef = React.useRef<L.Map | null>(null);
    const markerRef = React.useRef<L.Marker | null>(null);
    const onChangeRef = React.useRef(onChange);
    const [locating, setLocating] = React.useState(false);
    const [locationMessage, setLocationMessage] = React.useState('');

    React.useEffect(() => {
        onChangeRef.current = onChange;
    }, [onChange]);

    React.useEffect(() => {
        if (!containerRef.current || mapRef.current) return undefined;

        const map = L.map(containerRef.current, { scrollWheelZoom: false }).setView([latitude, longitude], 14);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 19,
        }).addTo(map);
        const marker = L.marker([latitude, longitude], {
            draggable: true,
            icon: L.divIcon({ className: 'buyer-address-marker', html: '<span></span>', iconSize: [26, 36], iconAnchor: [13, 34] }),
        }).addTo(map);
        marker.bindTooltip(tooltip);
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
        const invalidateFrame = requestAnimationFrame(() => {
            if (mapRef.current === map && containerRef.current?.isConnected) {
                map.invalidateSize();
            }
        });

        return () => {
            cancelAnimationFrame(invalidateFrame);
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

    return <div className="buyer-address-map-shell">
        <div className="buyer-address-map" ref={containerRef} aria-label="Delivery location map" />
        {showAutoPin && <>
            <button type="button" className="buyer-address-auto-pin" onClick={autoPinLocation} disabled={locating}>
                {locating ? 'Locating…' : 'Auto pin'}
            </button>
            {locationMessage && <p className={`buyer-address-auto-pin-message${locationMessage === 'Your location was pinned.' ? ' success' : ''}`} role={locationMessage === 'Your location was pinned.' ? 'status' : 'alert'}>{locationMessage}</p>}
        </>}
    </div>;
}
