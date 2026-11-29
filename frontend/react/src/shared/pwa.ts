const PWA_DISPLAY_MODE_QUERIES = [
    '(display-mode: standalone)',
    '(display-mode: fullscreen)',
    '(display-mode: minimal-ui)',
    '(display-mode: window-controls-overlay)',
];

export function isRunningAsPWA(): boolean {
    if (typeof window === 'undefined') return false;

    const navigatorWithStandalone = window.navigator as Navigator & { standalone?: boolean };
    if (navigatorWithStandalone.standalone === true) return true;

    return typeof window.matchMedia === 'function'
        && PWA_DISPLAY_MODE_QUERIES.some((query) => window.matchMedia(query).matches);
}
