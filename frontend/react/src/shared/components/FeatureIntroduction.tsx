import React from 'react';
import { createPortal } from 'react-dom';
import api from '../../lib/api';
import { useAccessibleDialog } from '../hooks/useAccessibleDialog';
import { featureIntroductions, featuresForRole, type FeatureIntroductionKey, type WorkspaceRole } from '../featureIntroductions';
import { FeatureIntroductionArt } from './FeatureIntroductionArt';
import './feature-introduction.css';

type FeatureIntroductionResponse = {
    enabled: boolean;
    features: { key: string; version: number; acknowledged: boolean }[];
};

type FeatureIntroductionHostProps = {
    userId: number;
    role: WorkspaceRole;
    activeFeatureKey: FeatureIntroductionKey | null;
    suppressAutomatic?: boolean;
};

type FeatureGuideEvent = CustomEvent<{ featureKey?: unknown }>;

const dismissedThisSession = new Set<string>();

function sessionKey(userId: number, role: WorkspaceRole, key: string, version: number): string {
    return `${userId}:${role}:${key}:${version}`;
}

function reportError(error: unknown): string {
    if (typeof error === 'object' && error !== null && 'userMessage' in error && typeof error.userMessage === 'string') {
        return error.userMessage;
    }

    return 'Feature guide settings could not be loaded. Please try again.';
}

function hasOtherDialog(): boolean {
    return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'))
        .some((dialog) => !dialog.classList.contains('farmgate-feature-introduction-dialog')
            && dialog.getAttribute('aria-hidden') !== 'true');
}

export function FeatureIntroductionButton(_props: { featureKey: FeatureIntroductionKey | null; role: WorkspaceRole }) {
    return null;
}

export function FeatureIntroductionHost({ userId, role, activeFeatureKey, suppressAutomatic = false }: FeatureIntroductionHostProps) {
    const [response, setResponse] = React.useState<FeatureIntroductionResponse | null>(null);
    const [loadingError, setLoadingError] = React.useState('');
    const [selectedKey, setSelectedKey] = React.useState<FeatureIntroductionKey | null>(null);
    const [acknowledging, setAcknowledging] = React.useState(false);
    const [actionError, setActionError] = React.useState('');
    const selectedFeature = selectedKey ? featureIntroductions[selectedKey] : null;
    const dialogRef = useAccessibleDialog<HTMLDivElement>(selectedFeature !== null, () => dismissGuide());
    const featuresRef = React.useRef(response?.features ?? []);
    featuresRef.current = response?.features ?? [];
    const selectedKeyRef = React.useRef(selectedKey);
    selectedKeyRef.current = selectedKey;

    React.useEffect(() => {
        let mounted = true;
        setResponse(null);
        setLoadingError('');
        api.get<FeatureIntroductionResponse>('/api/feature-introductions').then(({ data }) => {
            if (!mounted) return;
            if (typeof data.enabled !== 'boolean' || !Array.isArray(data.features)) {
                throw new Error('Invalid feature introduction response.');
            }
            setResponse(data);
        }).catch((error: unknown) => {
            if (mounted) setLoadingError(reportError(error));
        });

        return () => { mounted = false; };
    }, [role, userId]);

    React.useEffect(() => {
        if (!response?.enabled || suppressAutomatic || !activeFeatureKey) return undefined;
        const definition = featureIntroductions[activeFeatureKey];
        if (definition.role !== role) return undefined;
        const serverFeature = response.features.find((item) => item.key === activeFeatureKey && item.version === definition.version);
        if (!serverFeature || serverFeature.acknowledged
            || dismissedThisSession.has(sessionKey(userId, role, activeFeatureKey, definition.version))) return undefined;

        let timer = 0;
        const attemptOpen = () => {
            if (selectedKeyRef.current || hasOtherDialog()) return false;
            setActionError('');
            setSelectedKey(activeFeatureKey);
            return true;
        };
        if (attemptOpen()) return undefined;

        const observer = new MutationObserver(() => {
            if (attemptOpen()) observer.disconnect();
        });
        observer.observe(document.body, { childList: true, subtree: true });
        timer = window.setTimeout(() => observer.disconnect(), 30_000);

        return () => {
            window.clearTimeout(timer);
            observer.disconnect();
        };
    }, [activeFeatureKey, response, role, suppressAutomatic, userId]);

    React.useEffect(() => {
        function handleManualOpen(event: Event) {
            const featureKey = (event as FeatureGuideEvent).detail?.featureKey;
            if (typeof featureKey !== 'string' || !(featureKey in featureIntroductions)) return;
            const key = featureKey as FeatureIntroductionKey;
            if (featureIntroductions[key].role !== role) return;
            setActionError('');
            setSelectedKey(key);
        }

        function handlePreferenceChange(event: Event) {
            const enabled = (event as CustomEvent<{ enabled?: unknown }>).detail?.enabled;
            if (typeof enabled === 'boolean') setResponse((current) => current ? { ...current, enabled } : current);
        }

        function handleReset() {
            setResponse((current) => current ? {
                ...current,
                features: current.features.map((feature) => ({ ...feature, acknowledged: false })),
            } : current);
        }

        window.addEventListener('farmgate:open-feature-introduction', handleManualOpen);
        window.addEventListener('farmgate:feature-introductions-preference', handlePreferenceChange);
        window.addEventListener('farmgate:feature-introductions-reset', handleReset);
        return () => {
            window.removeEventListener('farmgate:open-feature-introduction', handleManualOpen);
            window.removeEventListener('farmgate:feature-introductions-preference', handlePreferenceChange);
            window.removeEventListener('farmgate:feature-introductions-reset', handleReset);
        };
    }, [role]);

    React.useEffect(() => {
        if (!selectedFeature) return undefined;
        const oldOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = oldOverflow; };
    }, [selectedFeature]);

    function dismissGuide() {
        if (selectedKey) {
            const definition = featureIntroductions[selectedKey];
            dismissedThisSession.add(sessionKey(userId, role, selectedKey, definition.version));
        }
        setSelectedKey(null);
        setActionError('');
    }

    async function acknowledgeGuide() {
        if (!selectedKey || acknowledging) return;
        const feature = featureIntroductions[selectedKey];
        setAcknowledging(true);
        setActionError('');
        try {
            await api.post('/api/feature-introductions/acknowledge', {
                feature_key: selectedKey,
                feature_version: feature.version,
            });
            setResponse((current) => current ? {
                ...current,
                features: current.features.map((item) => item.key === selectedKey && item.version === feature.version
                    ? { ...item, acknowledged: true }
                    : item),
            } : current);
            setSelectedKey(null);
        } catch (error: unknown) {
            setActionError(reportError(error));
        } finally {
            setAcknowledging(false);
        }
    }

    if (!selectedFeature || !selectedKey) {
        return loadingError ? <span className="sr-only" role="status">{loadingError}</span> : null;
    }

    const titleId = `feature-introduction-title-${selectedKey.replaceAll('.', '-')}`;
    const descriptionId = `feature-introduction-description-${selectedKey.replaceAll('.', '-')}`;

    return createPortal(<div
        className="farmgate-feature-introduction-backdrop"
        role="presentation"
        onMouseDown={(event) => {
            if (event.target === event.currentTarget && !acknowledging) dismissGuide();
        }}
    >
        <div
            ref={dialogRef}
            className="farmgate-feature-introduction-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            tabIndex={-1}
        >
            <button type="button" className="farmgate-feature-introduction-close" aria-label="Close feature guide" onClick={dismissGuide} disabled={acknowledging}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
            <span className="farmgate-feature-introduction-handle" aria-hidden="true" />
            <FeatureIntroductionArt icon={selectedFeature.icon} title={selectedFeature.title} />
            <div className="farmgate-feature-introduction-copy">
                <p className="farmgate-feature-introduction-eyebrow">A quick guide to</p>
                <h2 id={titleId}>{selectedFeature.title}</h2>
                <p id={descriptionId}>{selectedFeature.description}</p>
            </div>
            {actionError && <p className="farmgate-feature-introduction-error" role="alert">{actionError}</p>}
            <button type="button" className="farmgate-feature-introduction-acknowledge" onClick={() => void acknowledgeGuide()} disabled={acknowledging}>
                {acknowledging ? 'Saving…' : 'Got it'}
            </button>
        </div>
    </div>, document.body);
}

export function FeatureGuidesSettings({ role }: { role: WorkspaceRole }) {
    const [settings, setSettings] = React.useState<FeatureIntroductionResponse | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [errorMessage, setErrorMessage] = React.useState('');
    const [notice, setNotice] = React.useState('');
    const roleFeatures = featuresForRole(role);

    React.useEffect(() => {
        let mounted = true;
        api.get<FeatureIntroductionResponse>('/api/feature-introductions').then(({ data }) => {
            if (mounted) setSettings(data);
        }).catch((error: unknown) => {
            if (mounted) setErrorMessage(reportError(error));
        });
        return () => { mounted = false; };
    }, [role]);

    async function updateEnabled(enabled: boolean) {
        if (busy) return;
        setBusy(true);
        setErrorMessage('');
        setNotice('');
        try {
            const { data } = await api.put<{ enabled: boolean }>('/api/feature-introductions/preferences', { enabled });
            setSettings((current) => current ? { ...current, enabled: data.enabled } : current);
            window.dispatchEvent(new CustomEvent('farmgate:feature-introductions-preference', { detail: { enabled: data.enabled } }));
            setNotice(data.enabled ? 'Feature introductions are enabled.' : 'Automatic feature introductions are turned off.');
        } catch (error: unknown) {
            setErrorMessage(reportError(error));
        } finally {
            setBusy(false);
        }
    }

    async function resetAcknowledgements() {
        if (busy) return;
        setBusy(true);
        setErrorMessage('');
        setNotice('');
        try {
            const { data } = await api.delete<{ deleted_acknowledgements: number }>('/api/feature-introductions/acknowledgements');
            setSettings((current) => current ? {
                ...current,
                features: current.features.map((feature) => ({ ...feature, acknowledged: false })),
            } : current);
            window.dispatchEvent(new Event('farmgate:feature-introductions-reset'));
            setNotice(`${data.deleted_acknowledgements} feature guide acknowledgement${data.deleted_acknowledgements === 1 ? '' : 's'} reset.`);
        } catch (error: unknown) {
            setErrorMessage(reportError(error));
        } finally {
            setBusy(false);
        }
    }

    return <section className="farmgate-feature-guides-settings" aria-labelledby={`feature-guides-heading-${role.toLowerCase()}`}>
        <p className="eyebrow">Help &amp; learning</p>
        <h2 id={`feature-guides-heading-${role.toLowerCase()}`}>Feature guides</h2>
        <p>Choose whether new feature introductions open automatically. You can reopen any guide whenever you need it.</p>
        {settings ? <label className="farmgate-feature-guides-toggle">
            <span><strong>Show feature introductions</strong><small>New accounts have this enabled by default. Existing accounts can turn it on at any time.</small></span>
            <input type="checkbox" checked={settings.enabled} disabled={busy} onChange={(event) => void updateEnabled(event.target.checked)} />
        </label> : <p role="status">Loading guide preferences…</p>}
        <div className="farmgate-feature-guides-actions">
            <button type="button" disabled={busy || !settings} onClick={() => void resetAcknowledgements()}>Reset feature introductions</button>
            <details>
                <summary>View available guides</summary>
                <ul>
                    {roleFeatures.map(([key, feature]) => <li key={key}>
                        <div><strong>{feature.title}</strong><span>{feature.description}</span></div>
                        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('farmgate:open-feature-introduction', { detail: { featureKey: key } }))}>Open</button>
                    </li>)}
                </ul>
            </details>
        </div>
        {notice && <p className="farmgate-feature-guides-notice" role="status">{notice}</p>}
        {errorMessage && <p className="farmgate-feature-guides-error" role="alert">{errorMessage}</p>}
    </section>;
}
