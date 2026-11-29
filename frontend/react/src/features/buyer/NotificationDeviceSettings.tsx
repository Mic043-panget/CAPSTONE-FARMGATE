import React from 'react';
import { getApps, initializeApp } from 'firebase/app';
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import api from '../../lib/api';
import { showError, showSuccess } from '../../lib/alerts';

type FirebaseWebConfig = {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket?: string;
    messagingSenderId: string;
    appId: string;
};

type PushConfig = { enabled: boolean; firebase: FirebaseWebConfig | null; vapid_key: string | null };

function firebaseMessaging(config: FirebaseWebConfig) {
    const app = getApps().find((candidate) => candidate.name === '[DEFAULT]')
        ?? initializeApp(config);

    return getMessaging(app);
}

type DeviceNotificationSettingsState = {
    browserPermission: NotificationPermission | 'unsupported';
    browserPermissionMessage: string;
    pushConfig: PushConfig | null;
    pushSubscribed: boolean;
    pushBusy: boolean;
    pushMessage: string;
    enableBrowserNotifications: () => Promise<void>;
    disableDeviceNotifications: () => Promise<void>;
};

export function useDeviceNotificationSettings(): DeviceNotificationSettingsState {
    const [browserPermission, setBrowserPermission] = React.useState<NotificationPermission | 'unsupported'>(() => (
        typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'
    ));
    const [browserPermissionMessage, setBrowserPermissionMessage] = React.useState('');
    const [pushConfig, setPushConfig] = React.useState<PushConfig | null>(null);
    const [pushSubscribed, setPushSubscribed] = React.useState(false);
    const [pushToken, setPushToken] = React.useState<string | null>(null);
    const [pushBusy, setPushBusy] = React.useState(false);
    const [pushMessage, setPushMessage] = React.useState('');

    React.useEffect(() => {
        let active = true;
        api.get<PushConfig>('/api/notifications/push-config')
            .then(async ({ data }) => {
                if (!active) return;
                setPushConfig(data);
                if (!data.enabled || !data.firebase || !data.vapid_key
                    || browserPermission !== 'granted'
                    || !('serviceWorker' in navigator)
                    || !('PushManager' in window)) return;
                if (!await isSupported()) return;

                const registration = await navigator.serviceWorker.register('/service-worker.js');
                const token = await getToken(firebaseMessaging(data.firebase), {
                    vapidKey: data.vapid_key,
                    serviceWorkerRegistration: registration,
                });
                if (!token) throw new Error('Device registration returned no token.');
                await api.post('/api/notifications/push-subscriptions', { provider: 'fcm', token });
                if (active) {
                    setPushToken(token);
                    setPushSubscribed(true);
                    setPushMessage('');
                }
            })
            .catch((requestError: { userMessage?: string }) => {
                if (active) setPushMessage(requestError.userMessage ?? 'Device registration could not be completed.');
            });

        return () => { active = false; };
    }, [browserPermission]);

    async function enableBrowserNotifications(): Promise<void> {
        if (browserPermission === 'unsupported' || !('serviceWorker' in navigator) || !('PushManager' in window) || !window.isSecureContext || !await isSupported()) {
            setBrowserPermissionMessage('Background device notifications are not supported here. In-app notifications and email remain available.');
            return;
        }
        if (!pushConfig?.enabled || !pushConfig.firebase || !pushConfig.vapid_key) {
            setBrowserPermissionMessage('Device notifications are not configured on this Farmgate server. In-app notifications and email remain available.');
            return;
        }
        setPushBusy(true);
        setBrowserPermissionMessage('');
        setPushMessage('');
        try {
            const permission = browserPermission === 'granted'
                ? 'granted'
                : await window.Notification.requestPermission();
            setBrowserPermission(permission);
            if (permission !== 'granted') {
                setBrowserPermissionMessage(permission === 'denied'
                    ? 'Permission is blocked. To enable device notifications, change Farmgate’s notification permission in your browser site settings.'
                    : 'Permission was not granted. In-app notifications and email remain available.');
                if (permission === 'denied') showError('Device notification permission is blocked in browser settings.');
                return;
            }

            const registration = await navigator.serviceWorker.register('/service-worker.js');
            const token = await getToken(firebaseMessaging(pushConfig.firebase), {
                vapidKey: pushConfig.vapid_key,
                serviceWorkerRegistration: registration,
            });
            if (!token) throw new Error('Firebase did not return a device registration token.');
            await api.post('/api/notifications/push-subscriptions', { provider: 'fcm', token });
            setPushToken(token);
            setPushSubscribed(true);
            setPushMessage('');
            setBrowserPermissionMessage('Device notifications are enabled. Important updates can appear even when Farmgate is closed.');
            showSuccess('Device notifications have been enabled.');
        } catch {
            setPushMessage('Device registration failed. Try again to enable notifications.');
            setBrowserPermissionMessage('Device notifications could not be enabled. In-app notifications and email remain available.');
            showError('Device notifications could not be enabled. Please try again.');
        } finally {
            setPushBusy(false);
        }
    }

    async function disableDeviceNotifications(): Promise<void> {
        setPushBusy(true);
        try {
            if (pushToken && pushConfig?.firebase) {
                await api.delete('/api/notifications/push-subscriptions', {
                    data: { provider: 'fcm', token: pushToken },
                });
                if (await isSupported()) {
                    await deleteToken(firebaseMessaging(pushConfig.firebase));
                }
            }
            setPushToken(null);
            setPushSubscribed(false);
            setPushMessage('');
            setBrowserPermissionMessage('Device notifications are disabled for this browser. In-app notifications and email remain available.');
            showSuccess('Device notifications have been disabled on this browser.');
        } catch {
            setBrowserPermissionMessage('Device notification settings could not be updated. Please try again.');
            showError('Device notifications could not be disabled. Please try again.');
        } finally {
            setPushBusy(false);
        }
    }

    return {
        browserPermission,
        browserPermissionMessage,
        pushConfig,
        pushSubscribed,
        pushBusy,
        pushMessage,
        enableBrowserNotifications,
        disableDeviceNotifications,
    };
}

export function NotificationDeviceSettingsControls({
    browserPermission,
    browserPermissionMessage,
    pushConfig,
    pushSubscribed,
    pushBusy,
    pushMessage,
    enableBrowserNotifications,
    disableDeviceNotifications,
}: DeviceNotificationSettingsState) {
    const browserSupportsPush = browserPermission !== 'unsupported'
        && typeof window !== 'undefined'
        && 'serviceWorker' in navigator
        && 'PushManager' in window
        && window.isSecureContext;
    const configured = Boolean(pushConfig?.enabled && pushConfig.firebase && pushConfig.vapid_key);
    const enabled = configured && browserPermission === 'granted' && pushSubscribed;
    const status = !browserSupportsPush ? 'Unsupported browser'
        : browserPermission === 'denied' ? 'Permission blocked'
            : pushBusy ? pushSubscribed ? 'Updating settings' : 'Registering device'
                : !pushConfig ? pushMessage ? 'Settings unavailable' : 'Checking settings'
                    : !configured ? 'Not configured'
                        : enabled ? 'Enabled'
                            : pushMessage ? 'Registration failed'
                                : browserPermission === 'granted' ? 'Registering device'
                                    : 'Permission required';
    const message = browserPermissionMessage || pushMessage || (
        !browserSupportsPush ? 'Device notifications are unavailable here. In-app notifications and email remain available.'
            : browserPermission === 'denied' ? 'Permission is blocked. Change Farmgate’s notification permission in your browser site settings.'
                : !pushConfig ? 'Checking device notification settings.'
                    : !configured ? 'Device notifications are not configured on this server.'
                        : enabled ? 'This browser is registered for device notifications.'
                            : browserPermission === 'granted' ? 'Completing device registration.'
                                : 'Allow browser permission to receive important updates on this device.'
    );
    const canEnable = browserSupportsPush
        && browserPermission !== 'denied'
        && configured
        && !pushSubscribed;

    return <section className="farmgate-notification-device" aria-label="Device notifications">
        <div className="farmgate-device-information">
            <span className="farmgate-notification-device-icon farmgate-device-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
            </span>
            <div className="farmgate-device-copy">
                <div className="farmgate-device-heading">
                    <strong>Device notifications</strong>
                    <span className={`farmgate-device-status farmgate-device-status--${status.toLowerCase().replaceAll(' ', '-')}`} aria-live="polite">{status}</span>
                </div>
                <p aria-live="polite">{message}</p>
            </div>
        </div>
        {(pushSubscribed || canEnable) && <div className="farmgate-notification-device-actions farmgate-device-actions">
            {pushSubscribed
                ? <button type="button" onClick={() => void disableDeviceNotifications()} disabled={pushBusy}>{pushBusy ? 'Updating…' : 'Disable on this device'}</button>
                : <button type="button" onClick={() => void enableBrowserNotifications()} disabled={pushBusy}>{pushBusy ? 'Enabling…' : pushMessage && browserPermission === 'granted' ? 'Try again' : 'Enable'}</button>}
        </div>}
    </section>;
}

export function NotificationDeviceSettings() {
    return <NotificationDeviceSettingsControls {...useDeviceNotificationSettings()} />;
}
