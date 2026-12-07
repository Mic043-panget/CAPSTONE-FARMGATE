import L from 'leaflet';

export type MapPoint = [number, number];

export type RoadRoute = {
    points: L.LatLng[];
    distanceMeters: number | null;
    durationSeconds: number | null;
};

type RouteResponse = {
    routes?: {
        distance?: number;
        duration?: number;
        geometry?: {
            coordinates?: [number, number][];
        };
    }[];
};

export type FarmgateMapMarkerType = 'pickup' | 'dropoff' | 'rider' | 'location';

const markerPaths: Record<FarmgateMapMarkerType, string> = {
    pickup: '<path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-8h6v8"/>',
    dropoff: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    rider: '<path d="M3 5h12v12H3Z"/><path d="M15 9h4l3 4v4h-7Z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
    location: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
};

export function createFarmgateMapMarker(type: FarmgateMapMarkerType, additionalClassName = '') {
    return L.divIcon({
        className: `farmgate-marker-wrapper is-${type}${additionalClassName ? ` ${additionalClassName}` : ''}`,
        html: `<div class="farmgate-map-pin"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${markerPaths[type]}</svg></div>`,
        iconSize: [44, 50],
        iconAnchor: [22, 46],
        tooltipAnchor: [0, -44],
    });
}

export function createFarmgateMapTooltip(eyebrow: string, title: string, detail?: string): HTMLDivElement {
    const container = document.createElement('div');
    container.className = 'farmgate-map-tooltip-content';
    const label = document.createElement('span');
    label.className = 'farmgate-map-tooltip-eyebrow';
    label.textContent = eyebrow;
    const heading = document.createElement('strong');
    heading.textContent = title;
    container.append(label, heading);
    if (detail) {
        const description = document.createElement('small');
        description.textContent = detail;
        container.append(description);
    }
    return container;
}

export async function fetchRoadRoute(points: MapPoint[], signal: AbortSignal): Promise<RoadRoute> {
    if (points.length < 2) throw new Error('A road route needs at least two locations.');
    const coordinates = points.map(([latitude, longitude]) => `${longitude},${latitude}`).join(';');
    const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=full&geometries=geojson`, { signal });
    if (!response.ok) throw new Error('Road routing service returned an error.');
    const result = await response.json() as RouteResponse;
    const route = result.routes?.[0];
    const routeCoordinates = route?.geometry?.coordinates;
    if (!route || !routeCoordinates || routeCoordinates.length < 2) throw new Error('No drivable road route was found.');
    const pointsOnRoute = routeCoordinates.flatMap(([longitude, latitude]) => {
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
            || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return [];
        return [L.latLng(latitude, longitude)];
    });
    if (pointsOnRoute.length < 2) throw new Error('No valid drivable road route was found.');
    return {
        points: pointsOnRoute,
        distanceMeters: typeof route.distance === 'number' && Number.isFinite(route.distance) && route.distance >= 0 ? route.distance : null,
        durationSeconds: typeof route.duration === 'number' && Number.isFinite(route.duration) && route.duration >= 0 ? route.duration : null,
    };
}

export function formatRoadDistance(meters: number | null): string {
    if (meters === null || !Number.isFinite(meters) || meters < 0) return 'Not available';
    return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;
}

export function formatRoadDuration(seconds: number | null): string {
    if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return 'Not available';
    const minutes = Math.max(1, Math.round(seconds / 60));
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    return remainingMinutes ? `${hours} hr ${remainingMinutes} min` : `${hours} hr`;
}

export function observeFarmgateMapResize(map: L.Map, container: HTMLElement): () => void {
    let frame = 0;
    const invalidate = () => {
        window.cancelAnimationFrame(frame);
        frame = window.requestAnimationFrame(() => map.invalidateSize({ pan: false }));
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(invalidate);
    observer?.observe(container);
    window.addEventListener('resize', invalidate);
    return () => {
        window.cancelAnimationFrame(frame);
        observer?.disconnect();
        window.removeEventListener('resize', invalidate);
    };
}

export function farmgateMapFitBoundsOptions(map: L.Map, maxZoom = 16): L.FitBoundsOptions {
    const expandedMap = map.getContainer().closest<HTMLElement>('.farmgate-map-workspace.is-expanded');
    if (!expandedMap) return { padding: [44, 44], maxZoom };

    if (window.matchMedia('(max-width: 760px)').matches) {
        const sheetHeight = expandedMap.dataset.sheet === 'full'
            ? 0.86
            : expandedMap.dataset.sheet === 'collapsed'
                ? 0.15
                : 0.48;

        return {
            paddingTopLeft: [40, 40],
            paddingBottomRight: [40, Math.round(window.innerHeight * sheetHeight) + 24],
            maxZoom,
        };
    }

    return {
        paddingTopLeft: [390, 40],
        paddingBottomRight: [40, 40],
        maxZoom,
    };
}

export function addRoadTrail(points: L.LatLng[], color = '#285e48'): L.LayerGroup {
    return L.layerGroup([
        L.polyline(points, {
            color: '#fff',
            weight: 11,
            opacity: 0.92,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false,
        }),
        L.polyline(points, {
            color,
            weight: 6,
            opacity: 0.96,
            lineCap: 'round',
            lineJoin: 'round',
            className: 'farmgate-road-trail',
            interactive: true,
        }),
    ]);
}
