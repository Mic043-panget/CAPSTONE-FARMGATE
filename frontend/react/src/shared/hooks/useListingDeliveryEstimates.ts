import React from 'react';
import api from '../../lib/api';

type BuyerAddress = {
    id: number;
    city_municipality: string;
    province: string;
    is_default: boolean;
};

export type ListingDeliveryEstimate = {
    distance_km: number;
    travel_minutes: number;
};

const addressChangeEvent = 'farmgate:buyer-addresses-updated';

export function useListingDeliveryEstimates({ listingIds, enabled }: {
    listingIds: number[];
    enabled: boolean;
}) {
    const [addresses, setAddresses] = React.useState<BuyerAddress[]>([]);
    const [addressLoading, setAddressLoading] = React.useState(false);
    const [addressError, setAddressError] = React.useState('');
    const [estimateLoading, setEstimateLoading] = React.useState(false);
    const [estimateError, setEstimateError] = React.useState('');
    const [estimates, setEstimates] = React.useState<Record<number, ListingDeliveryEstimate | null>>({});
    const [addressRevision, setAddressRevision] = React.useState(0);
    const [addressRetry, setAddressRetry] = React.useState(0);
    const [estimateRetry, setEstimateRetry] = React.useState(0);
    const cache = React.useRef(new Map<string, ListingDeliveryEstimate | null>());
    const idsKey = [...new Set(listingIds)].sort((left, right) => left - right).join(',');
    const address = addresses.find((savedAddress) => savedAddress.is_default) ?? addresses[0] ?? null;

    React.useEffect(() => {
        if (!enabled) {
            setAddresses([]);
            setAddressLoading(false);
            setAddressError('');
            return undefined;
        }

        let current = true;
        const loadAddresses = async () => {
            setAddressLoading(true);
            setAddressError('');
            setAddresses([]);
            try {
                const response = await api.get<{ addresses: BuyerAddress[] }>('/api/buyer/addresses');
                if (!current) return;
                setAddresses(response.data.addresses);
                cache.current.clear();
                setAddressRevision((revision) => revision + 1);
            } catch (requestError: any) {
                if (current) {
                    setAddressError(requestError.userMessage ?? 'Your delivery address could not be loaded.');
                }
            } finally {
                if (current) setAddressLoading(false);
            }
        };
        const refreshAddresses = () => { void loadAddresses(); };

        void loadAddresses();
        window.addEventListener(addressChangeEvent, refreshAddresses);
        return () => {
            current = false;
            window.removeEventListener(addressChangeEvent, refreshAddresses);
        };
    }, [addressRetry, enabled]);

    React.useEffect(() => {
        if (!enabled || !address || !idsKey) {
            setEstimates({});
            setEstimateLoading(false);
            setEstimateError('');
            return undefined;
        }

        let current = true;
        const requestedIds = idsKey.split(',').map(Number).filter(Number.isSafeInteger);
        const cacheKey = (listingId: number) => `${addressRevision}:${address.id}:${listingId}`;
        const cachedEstimates: Record<number, ListingDeliveryEstimate | null> = {};
        const missingIds: number[] = [];

        for (const listingId of requestedIds) {
            const key = cacheKey(listingId);
            if (cache.current.has(key)) {
                cachedEstimates[listingId] = cache.current.get(key) ?? null;
            } else {
                missingIds.push(listingId);
            }
        }
        setEstimates(cachedEstimates);
        setEstimateError('');

        if (!missingIds.length) {
            setEstimateLoading(false);
            return undefined;
        }

        setEstimateLoading(true);
        api.post<{ estimates: Record<string, ListingDeliveryEstimate | null> }>('/api/listings/delivery-estimates', {
            address_id: address.id,
            listing_ids: missingIds,
        }).then(({ data }) => {
            if (!current) return;
            const resolved = { ...cachedEstimates };
            for (const listingId of missingIds) {
                const estimate = data.estimates[String(listingId)] ?? null;
                cache.current.set(cacheKey(listingId), estimate);
                resolved[listingId] = estimate;
            }
            setEstimates(resolved);
        }).catch((requestError: any) => {
            if (current) {
                setEstimateError(requestError.userMessage ?? 'Road travel estimates are temporarily unavailable.');
            }
        }).finally(() => {
            if (current) setEstimateLoading(false);
        });

        return () => { current = false; };
    }, [address?.id, addressRevision, enabled, estimateRetry, idsKey]);

    const error = addressError || estimateError;
    const destinationLabel = address
        ? [address.city_municipality, address.province].filter(Boolean).join(', ')
        : null;

    return {
        estimates,
        addressLoading,
        estimateLoading,
        error,
        destinationLabel,
        hasAddress: Boolean(address),
        retry: () => {
            if (addressError) setAddressRetry((retry) => retry + 1);
            else setEstimateRetry((retry) => retry + 1);
        },
    };
}
