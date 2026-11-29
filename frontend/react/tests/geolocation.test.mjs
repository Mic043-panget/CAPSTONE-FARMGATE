import assert from 'node:assert/strict';
import test from 'node:test';

import { LocationRequestError, requestBuyerCoordinates } from './.geolocation-build/geolocation.js';

test('resolves current coordinates only after a location request and uses a bounded low-power request', async () => {
    let requestOptions;
    const result = await requestBuyerCoordinates({
        getCurrentPosition(success, _failure, options) {
            requestOptions = options;
            success({ coords: { latitude: 14.6, longitude: 121.0 } });
        },
    });

    assert.deepEqual(result, { latitude: 14.6, longitude: 121.0 });
    assert.deepEqual(requestOptions, { enableHighAccuracy: false, timeout: 10_000, maximumAge: 0 });
});

test('reports denied, unavailable, and timed-out location requests distinctly', async () => {
    for (const [code, reason] of [[1, 'denied'], [2, 'unavailable'], [3, 'timeout']]) {
        await assert.rejects(
            requestBuyerCoordinates({
                getCurrentPosition(_success, failure) {
                    failure({ code });
                },
            }),
            (error) => error instanceof LocationRequestError && error.reason === reason,
        );
    }
});

test('reports unsupported and invalid browser location data without returning coordinates', async () => {
    await assert.rejects(requestBuyerCoordinates(undefined), (error) => error.reason === 'unsupported');
    await assert.rejects(
        requestBuyerCoordinates({
            getCurrentPosition(success) {
                success({ coords: { latitude: Number.NaN, longitude: 121 } });
            },
        }),
        (error) => error.reason === 'unavailable',
    );
});
