import React from 'react';
import api from '../../lib/api';
import { confirmAction, showSuccess } from '../../lib/alerts';
import { FileDropzone } from '../../shared/components/FileDropzone';
import { ImageUploadPreview, IMAGE_UPLOAD_HINT, imageUploadError } from '../../shared/components/ImageUploadPreview';

type PaymentMethod = 'COD' | 'GCASH' | 'QRPH';
type QrMethod = Exclude<PaymentMethod, 'COD'>;
type Settings = {
    seller_payment_methods: PaymentMethod[];
    supported_payment_methods: PaymentMethod[];
    payment_qr_codes: Partial<Record<QrMethod, string | null>>;
};
type BusyAction = `${QrMethod}-upload` | `${QrMethod}-remove` | 'methods' | null;

const QR_METHODS: { value: QrMethod; label: string; detail: string }[] = [
    { value: 'GCASH', label: 'GCash', detail: 'Upload your GCash wallet QR code.' },
    { value: 'QRPH', label: 'QR Ph (wallet)', detail: 'Use a wallet-owned QR Ph code, not a bank receive-money QR.' },
];

export function SellerPaymentSettings({ onError }: { onError: (message: string) => void }) {
    const [settings, setSettings] = React.useState<Settings | null>(null);
    const [selectedFiles, setSelectedFiles] = React.useState<Partial<Record<QrMethod, File | null>>>({});
    const [busy, setBusy] = React.useState<BusyAction>(null);
    const [loading, setLoading] = React.useState(true);
    const [loadError, setLoadError] = React.useState('');

    const refresh = React.useCallback(async () => {
        setLoadError('');
        try {
            const response = await api.get<{ settings: Settings }>('/api/seller/fulfillment-settings');
            setSettings(response.data.settings);
        } catch (requestError: any) {
            const message = requestError.userMessage ?? requestError.response?.data?.message ?? 'Payment settings could not be loaded.';
            setLoadError(message);
            onError(message);
        } finally {
            setLoading(false);
        }
    }, [onError]);

    React.useEffect(() => { void refresh(); }, [refresh]);

    async function uploadQr(method: QrMethod, file: File | null) {
        if (!file) return;
        const validationError = imageUploadError(file);
        if (validationError) {
            onError(validationError);
            return;
        }
        setBusy(`${method}-upload`);
        try {
            const data = new FormData();
            data.set('qr', file);
            await api.post(`/api/seller/payment-qr/${method}`, data);
            setSelectedFiles((current) => ({ ...current, [method]: null }));
            showSuccess(method === 'GCASH'
                ? 'GCash QR saved. GCash is now available to buyers at checkout.'
                : 'QR Ph QR saved. Enable the method when you are ready to accept it.');
            await refresh();
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The payment QR could not be saved.');
        } finally {
            setBusy(null);
        }
    }

    async function toggleMethod(method: QrMethod, enabled: boolean) {
        if (!settings) return;
        if (enabled && !settings.payment_qr_codes[method]) {
            onError('Upload a QR code before enabling this payment method.');
            return;
        }
        const nextMethods = settings.seller_payment_methods.filter((value) => value !== method);
        if (enabled) nextMethods.push(method);
        setBusy('methods');
        try {
            const response = await api.patch<{ settings: Settings }>('/api/seller/fulfillment-settings', {
                seller_payment_methods: ['COD', ...nextMethods],
            });
            setSettings(response.data.settings);
            showSuccess(`${method === 'GCASH' ? 'GCash' : 'QR Ph'} ${enabled ? 'enabled' : 'disabled'} for new orders.`);
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Payment methods could not be updated.');
            await refresh();
        } finally {
            setBusy(null);
        }
    }

    async function removeQr(method: QrMethod) {
        if (!settings?.payment_qr_codes[method]) return;
        if (!await confirmAction({
            title: `Remove your ${method === 'GCASH' ? 'GCash' : 'QR Ph'} QR?`,
            text: 'This disables the payment method for new orders. Existing orders keep their saved payment QR.',
            confirmText: 'Remove QR',
            danger: true,
        })) return;
        setBusy(`${method}-remove`);
        try {
            await api.delete(`/api/seller/payment-qr/${method}`);
            showSuccess('Payment QR removed. Existing orders are unchanged.');
            await refresh();
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The payment QR could not be removed.');
        } finally {
            setBusy(null);
        }
    }

    return <section className="seller-settings-section seller-payment-settings" aria-labelledby="seller-payment-settings-title">
        <div className="seller-work-heading settings-category-heading">
            <span className="settings-section-icon"><span aria-hidden="true">₱</span></span>
            <div><p className="eyebrow">Payments received by your farm</p><h3 id="seller-payment-settings-title">Payment methods</h3><p>Cash on delivery is always available. Upload your own QR before enabling GCash or QR Ph.</p></div>
        </div>
        {loading ? <p className="seller-loading" role="status">Loading payment settings...</p>
            : loadError ? <p className="seller-orders-error" role="alert">{loadError} <button type="button" onClick={() => void refresh()}>Try again</button></p>
                : settings && <>
                    <label className="buyer-account-setting-toggle seller-payment-method-toggle">
                        <span><strong>Cash on delivery</strong><small>Always available for buyers. Payment is collected during handover or delivery.</small></span>
                        <input type="checkbox" checked disabled aria-label="Cash on delivery is always enabled" />
                    </label>
                    <p className="seller-payment-security-note">QR payments go directly to your wallet. Farmgate does not receive or process these funds. Verify the transaction in your wallet before approving a buyer's payment proof.</p>
                    <div className="seller-payment-method-list">
                        {QR_METHODS.map(({ value, label, detail }) => {
                            const qrUrl = settings.payment_qr_codes[value];
                            const enabled = settings.seller_payment_methods.includes(value);
                            return <article className="seller-payment-method-card" key={value}>
                                <header>
                                    <div><h4>{label}</h4><p>{detail}</p></div>
                                    <label className="buyer-account-setting-toggle">
                                        <span><strong>{enabled ? 'Enabled' : 'Disabled'}</strong><small>For new orders</small></span>
                                        <input
                                            type="checkbox"
                                            checked={enabled}
                                            disabled={!qrUrl || busy !== null}
                                            onChange={(event) => void toggleMethod(value, event.target.checked)}
                                            aria-label={`${enabled ? 'Disable' : 'Enable'} ${label} for new orders`}
                                        />
                                    </label>
                                </header>
                                {qrUrl
                                    ? <div className="seller-payment-qr-preview"><img src={qrUrl} alt={`${label} payment QR`} /><span>QR uploaded</span></div>
                                    : <p className="seller-payment-qr-empty">No QR uploaded yet. Buyers cannot select this method.</p>}
                                <FileDropzone
                                    label={`${qrUrl ? 'Replace' : 'Upload'} ${label} QR`}
                                    accept="image/jpeg,image/png,image/webp"
                                    disabled={busy !== null}
                                    buttonLabel={busy === `${value}-upload` ? 'Uploading...' : qrUrl ? 'Choose replacement QR' : 'Choose QR image'}
                                    onFiles={(files) => {
                                        const file = files[0] ?? null;
                                        setSelectedFiles((current) => ({ ...current, [value]: file }));
                                        void uploadQr(value, file);
                                    }}
                                    helperText={IMAGE_UPLOAD_HINT}
                                />
                                {selectedFiles[value] && <ImageUploadPreview file={selectedFiles[value] ?? null} alt={`${label} QR upload preview`} />}
                                {qrUrl && <button className="seller-text-action" type="button" disabled={busy !== null} onClick={() => void removeQr(value)}>
                                    {busy === `${value}-remove` ? 'Removing...' : `Remove ${label} QR`}
                                </button>}
                            </article>;
                        })}
                    </div>
                </>}
    </section>;
}
