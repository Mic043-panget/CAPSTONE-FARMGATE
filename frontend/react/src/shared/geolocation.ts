export type BuyerCoordinates = {
    latitude: number;
    longitude: number;
};

export type LocationRequestFailure = 'unsupported' | 'denied' | 'unavailable' | 'timeout';

export class LocationRequestError extends Error {
    constructor(public readonly reason: LocationRequestFailure) {
        const messages: Record<LocationRequestFailure, string> = {
            unsupported: 'Location is not available in this browser. Search by barangay or municipality instead.',
            denied: 'Location permission was denied. Search by barangay or municipality instead.',
            unavailable: 'Your location could not be determined. Search by barangay or municipality instead.',
            timeout: 'The location request timed out. Search by barangay or municipality instead.',
        };
        super(messages[reason]);
        this.name = 'LocationRequestError';
    }
}

export function requestBuyerCoordinates(
    geolocation: Pick<Geolocation, 'getCurrentPosition'> | undefined,
): Promise<BuyerCoordinates> {
    if (!geolocation) {
        return Promise.reject(new LocationRequestError('unsupported'));
    }

    return new Promise((resolve, reject) => {
        geolocation.getCurrentPosition(
            ({ coords }) => {
                if (!Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)
                    || coords.latitude < -90 || coords.latitude > 90
                    || coords.longitude < -180 || coords.longitude > 180) {
                    reject(new LocationRequestError('unavailable'));
                    return;
                }

                resolve({ latitude: coords.latitude, longitude: coords.longitude });
            },
            (error) => {
                const reason = error.code === 1 ? 'denied' : error.code === 3 ? 'timeout' : 'unavailable';
                reject(new LocationRequestError(reason));
            },
            { enableHighAccuracy: false, timeout: 10_000, maximumAge: 0 },
        );
    });
}
