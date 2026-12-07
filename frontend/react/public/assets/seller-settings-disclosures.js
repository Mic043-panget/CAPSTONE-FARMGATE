(() => {
    let setupProgressManaged = false;
    let setupProgressVisible = true;
    let setupWasComplete = false;
    let disclosureId = 0;
    const openingHoursState = new WeakMap();

    function setupComplete(aside) {
        const label = aside.querySelector('.account-setup-progress-heading strong')?.textContent ?? '';
        const match = /(\d+)\s+of\s+(\d+)\s+complete/i.exec(label);
        return Boolean(match && Number(match[2]) > 0 && Number(match[1]) >= Number(match[2]));
    }

    function syncSetupProgress() {
        const aside = document.getElementById('seller-setup-progress');
        if (!aside) return;

        const complete = setupComplete(aside);
        const button = document.querySelector('.settings-setup-progress-button');
        if (complete && !setupProgressManaged) {
            setupProgressManaged = true;
            setupProgressVisible = false;
        } else if (!complete && setupWasComplete) {
            setupProgressVisible = true;
        }

        setupWasComplete = complete;
        if (!setupProgressManaged) return;

        if (aside.hidden !== !setupProgressVisible) aside.hidden = !setupProgressVisible;
        if (button) {
            const label = setupProgressVisible ? 'Hide setup progress' : 'View setup progress';
            if (button.textContent !== label) button.textContent = label;
            if (button.getAttribute('aria-expanded') !== String(setupProgressVisible)) {
                button.setAttribute('aria-expanded', String(setupProgressVisible));
            }
        }
    }

    function syncOpeningHours(fieldset) {
        const legend = fieldset.querySelector(':scope > legend');
        if (!legend) return;

        let state = openingHoursState.get(fieldset);
        if (!state && fieldset.querySelector('.seller-opening-hours-toggle')) return;
        if (!state) {
            state = { expanded: false, button: null };
            openingHoursState.set(fieldset, state);
        }

        if (!state.button || !state.button.isConnected) {
            const button = document.createElement('button');
            button.className = 'seller-opening-hours-toggle';
            button.type = 'button';
            button.addEventListener('click', () => {
                state.expanded = !state.expanded;
                syncOpeningHours(fieldset);
            });
            state.button = button;
            legend.append(button);
        }

        const controlledElements = Array.from(fieldset.children).filter((child) => child !== legend);
        for (const element of controlledElements) {
            if (!element.id) {
                disclosureId += 1;
                element.id = `seller-opening-hours-content-${disclosureId}`;
            }
        }

        const buttonLabel = state.expanded ? 'Hide hours' : 'Show hours';
        if (state.button.textContent !== buttonLabel) state.button.textContent = buttonLabel;
        state.button.setAttribute('aria-label', `${state.expanded ? 'Hide' : 'Show'} opening hours`);
        state.button.setAttribute('aria-expanded', String(state.expanded));
        state.button.setAttribute('aria-controls', controlledElements.map((element) => element.id).join(' '));

        const collapsed = String(!state.expanded);
        if (fieldset.dataset.collapsed !== collapsed) fieldset.dataset.collapsed = collapsed;
    }

    function sync() {
        syncSetupProgress();
        document.querySelectorAll('fieldset.seller-opening-hours').forEach(syncOpeningHours);
    }

    document.addEventListener('click', (event) => {
        if (!(event.target instanceof Element) || !setupProgressManaged) return;

        const toggle = event.target.closest('.settings-setup-progress-button');
        const close = event.target.closest('#seller-setup-progress .account-setup-progress-close');
        if (!toggle && !close) return;

        event.preventDefault();
        event.stopPropagation();
        setupProgressVisible = Boolean(toggle && !setupProgressVisible);
        syncSetupProgress();
        if (close) {
            window.requestAnimationFrame(() => document.querySelector('.settings-setup-progress-button')?.focus());
        }
    }, true);

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['aria-expanded', 'hidden'],
        characterData: true,
        childList: true,
        subtree: true,
    });
    sync();
})();
