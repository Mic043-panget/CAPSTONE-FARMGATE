import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../public/assets/pwa-viewport-lock.js', import.meta.url), 'utf8');

function viewportContent({ standalone = false, activeDisplayMode = '' } = {}) {
    let content = 'width=device-width, initial-scale=1.0';
    const window = {
        matchMedia: (query) => ({ matches: query === `(display-mode: ${activeDisplayMode})` }),
    };
    const navigator = { standalone };
    const document = {
        querySelector: (selector) => selector === 'meta[name="viewport"]'
            ? { setAttribute: (name, value) => { if (name === 'content') content = value; } }
            : null,
    };

    runInNewContext(source, { window, navigator, document });
    return content;
}

test('preserves pinch zoom in a regular browser', () => {
    assert.equal(viewportContent(), 'width=device-width, initial-scale=1.0');
});

test('disables page zoom in installed PWA display modes', () => {
    for (const activeDisplayMode of ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay']) {
        assert.match(viewportContent({ activeDisplayMode }), /maximum-scale=1, user-scalable=no/);
    }

    assert.match(viewportContent({ standalone: true }), /maximum-scale=1, user-scalable=no/);
});
