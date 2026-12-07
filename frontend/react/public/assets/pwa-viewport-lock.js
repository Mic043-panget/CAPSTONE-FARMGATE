(() => {
    const displayModes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
    const isStandalone = navigator.standalone === true
        || (typeof window.matchMedia === 'function'
            && displayModes.some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches));

    if (!isStandalone) return;

    document.querySelector('meta[name="viewport"]')?.setAttribute(
        'content',
        'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no',
    );
})();
