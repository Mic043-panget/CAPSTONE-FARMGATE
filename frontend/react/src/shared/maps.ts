import L from 'leaflet';

export type MapPoint = [number, number];

type RouteResponse = {
    routes?: {
        geometry?: {
            coordinates?: [number, number][];
        };
    }[];
};

export function createTruckMapIcon(className: string) {
    return L.divIcon({
        className,
        html: '<span><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z"/><circle cx="7.5" cy="18" r="1.8"/><circle cx="17.5" cy="18" r="1.8"/><path d="M17 10v3h4"/></svg></span>',
        iconSize: [48, 48],
        iconAnchor: [24, 24],
    });
}

export async function fetchRoadRoute(points: MapPoint[], signal: AbortSignal): Promise<L.LatLng[]> {
    if (points.length < 2) throw new Error('A road route needs at least two locations.');
    const coordinates = points.map(([latitude, longitude]) => `${longitude},${latitude}`).join(';');
    const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=full&geometries=geojson`, { signal });
    if (!response.ok) throw new Error('Road routing service returned an error.');
    const result = await response.json() as RouteResponse;
    const routeCoordinates = result.routes?.[0]?.geometry?.coordinates;
    if (!routeCoordinates || routeCoordinates.length < 2) throw new Error('No drivable road route was found.');
    return routeCoordinates.map(([longitude, latitude]) => L.latLng(latitude, longitude));
}

export function addRoadTrail(points: L.LatLng[], color: string): L.LayerGroup {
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
