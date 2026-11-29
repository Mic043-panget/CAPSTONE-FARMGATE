import assert from 'node:assert/strict';
import test from 'node:test';

import { isRunningAsPWA } from './.pwa-build/pwa.js';

const displayModeQueries = [
    '(display-mode: standalone)',
    '(display-mode: fullscreen)',
    '(display-mode: minimal-ui)',
    '(display-mode: window-controls-overlay)',
];

function withWindow(value, callback) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value, writable: true });
    try {
        callback();
    } finally {
        if (descriptor) {
            Object.defineProperty(globalThis, 'window', descriptor);
        } else {
            delete globalThis.window;
        }
    }
}

test('returns false outside a browser window', () => {
    withWindow(undefined, () => assert.equal(isRunningAsPWA(), false));
});

test('detects every supported installed display mode', () => {
    for (const activeQuery of displayModeQueries) {
        withWindow({
            navigator: {},
            matchMedia: (query) => ({ matches: query === activeQuery }),
        }, () => assert.equal(isRunningAsPWA(), true, activeQuery));
    }
});

test('detects iOS standalone mode and rejects a regular browser', () => {
    withWindow({
        navigator: { standalone: true },
        matchMedia: () => ({ matches: false }),
    }, () => assert.equal(isRunningAsPWA(), true));

    withWindow({
        navigator: { standalone: false },
        matchMedia: () => ({ matches: false }),
    }, () => assert.equal(isRunningAsPWA(), false));
});
