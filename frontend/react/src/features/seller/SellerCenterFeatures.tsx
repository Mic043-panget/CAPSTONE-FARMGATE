import React from 'react';
import api, { initializeCsrf } from '../../lib/api';
import type { SellerCenterSection, SellerCenterTab } from './sellerNavigation';

type Announcement = { id: number; title: string; message: string; publication_status: string; published_at: string | null };
type Voucher = { id: number; code: string; discount_type: string; discount_value: string; status: string; expires_at: string };
type CenterOverview = {
    shop_status: string;
    followers_count: number;
    announcements: Announcement[];
    vouchers: Voucher[];
    referral_code: { code: string; rewards_enabled: boolean };
    referrals: { id: number; reward_status: string; qualified_at: string | null; created_at: string }[];
    closure_request: { id: number; status: string; seller_reason: string; review_reason: string | null; requested_at: string } | null;
};

export function SellerCenterFeatures({
    onError,
    initialTab = 'marketing',
    initialSection = 'followers',
    onTabChanged,
}: {
    onError: (message: string) => void;
    initialTab?: SellerCenterTab;
    initialSection?: SellerCenterSection;
    onTabChanged?: (tab: SellerCenterTab) => void;
}) {
    const [tab, setTab] = React.useState<SellerCenterTab>(initialTab);
    const [overview, setOverview] = React.useState<CenterOverview | null>(null);
    const [loading, setLoading] = React.useState(true);
    const [saving, setSaving] = React.useState(false);
    const [notice, setNotice] = React.useState('');
    const [announcementTitle, setAnnouncementTitle] = React.useState('');
    const [announcementMessage, setAnnouncementMessage] = React.useState('');
    const [voucher, setVoucher] = React.useState({ code: '', discount_type: 'PERCENT', discount_value: '', minimum_order_amount: '', maximum_discount: '', redemption_limit: '', starts_at: '', expires_at: '' });
    const [closure, setClosure] = React.useState({ password: '', reason: '' });

    const load = React.useCallback(async () => {
        setLoading(true);
        try {
            const response = await api.get<CenterOverview>('/api/seller/center');
            setOverview(response.data);
        } catch (error: any) {
            onError(error.userMessage ?? error.response?.data?.message ?? 'Seller Center could not be loaded.');
        } finally {
            setLoading(false);
        }
    }, [onError]);

    React.useEffect(() => { void load(); }, [load]);
    React.useEffect(() => { setTab(initialTab); }, [initialTab]);
    React.useEffect(() => {
        if (loading || tab !== initialTab) return;
        const targetId = `seller-center-${initialSection}`;
        const frame = window.requestAnimationFrame(() => {
            document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [initialSection, initialTab, loading, tab]);

    function selectTab(nextTab: SellerCenterTab) {
        setTab(nextTab);
        onTabChanged?.(nextTab);
    }

    async function createAnnouncement(event: React.FormEvent) {
        event.preventDefault();
        setSaving(true);
        try {
            await initializeCsrf();
            const response = await api.post<{ announcement: Announcement }>('/api/seller/announcements', {
                title: announcementTitle,
                message: announcementMessage,
            });
            setAnnouncementTitle('');
            setAnnouncementMessage('');
            await publishAnnouncement(response.data.announcement.id);
        } catch (error: any) {
            onError(error.userMessage ?? error.response?.data?.message ?? 'Announcement could not be created.');
        } finally {
            setSaving(false);
        }
    }

    async function publishAnnouncement(id: number) {
        try {
            await initializeCsrf();
            await api.post(`/api/seller/announcements/${id}/publish`);
            setNotice('Announcement published to your shop. Notifications go only to opted-in followers.');
            await load();
        } catch (error: any) {
            onError(error.userMessage ?? error.response?.data?.message ?? 'Announcement could not be published.');
        }
    }

    async function createVoucher(event: React.FormEvent) {
        event.preventDefault();
        setSaving(true);
        try {
            await initializeCsrf();
            await api.post('/api/seller/vouchers', {
                ...voucher,
                starts_at: new Date(voucher.starts_at).toISOString(),
                expires_at: new Date(voucher.expires_at).toISOString(),
                minimum_order_amount: voucher.minimum_order_amount || 0,
                maximum_discount: voucher.maximum_discount || null,
                redemption_limit: voucher.redemption_limit || null,
            });
            setVoucher({ code: '', discount_type: 'PERCENT', discount_value: '', minimum_order_amount: '', maximum_discount: '', redemption_limit: '', starts_at: '', expires_at: '' });
            setNotice('Voucher created.');
            await load();
        } catch (error: any) {
            onError(error.userMessage ?? error.response?.data?.message ?? 'Voucher could not be created.');
        } finally {
            setSaving(false);
        }
    }

    async function changeVoucherStatus(item: Voucher) {
        setSaving(true);
        try {
            await initializeCsrf();
            await api.patch(`/api/seller/vouchers/${item.id}`, { status: item.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' });
            await load();
        } catch (error: any) {
            onError(error.userMessage ?? error.response?.data?.message ?? 'Voucher status could not be changed.');
        } finally {
            setSaving(false);
        }
    }

    async function requestClosure(event: React.FormEvent) {
        event.preventDefault();
        setSaving(true);
        try {
            await initializeCsrf();
            await api.post('/api/seller/shop-closure-requests', closure);
            setClosure({ password: '', reason: '' });
            setNotice('Your closure request has been submitted for administrator review.');
            await load();
        } catch (error: any) {
            onError(error.userMessage ?? error.response?.data?.message ?? 'Closure request could not be submitted.');
        } finally {
            setSaving(false);
        }
    }

    return <section className="seller-center-feature" aria-labelledby="seller-center-title">
        <header className="seller-center-feature-heading">
            <p className="eyebrow">Seller tools</p>
            <h2 id="seller-center-title">Seller Center</h2>
            <p>Connect with buyers and manage your shop.</p>
        </header>
        <div className="seller-center-tabs" role="tablist" aria-label="Seller Center sections">
            {([
                ['marketing', 'Followers & marketing'],
                ['closure', 'Shop closure'],
            ] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => selectTab(id)}>{label}</button>)}
        </div>
        {notice && <p className="seller-center-notice" role="status">{notice}</p>}
        {loading ? <p role="status">Loading Seller Center…</p> : tab === 'marketing' ? <div className="seller-center-marketing">
            <section className="seller-center-card" id="seller-center-followers">
                <p className="eyebrow">Shop community</p><h3>{overview?.followers_count ?? 0} followers</h3>
                <p>Followers can opt in to receive shop announcement notifications. Rewards are not enabled for referrals.</p>
                <div className="seller-center-referral" id="seller-center-referrals"><strong>Your referral code</strong><code>{overview?.referral_code?.code ?? '—'}</code><span>Referral rewards are disabled until Farmgate publishes an approved policy.</span></div>
                {overview?.referrals && overview.referrals.length > 0 && <ul className="seller-center-record-list">{overview.referrals.map((referral) => <li key={referral.id}>Referral · {referral.reward_status.toLowerCase().replaceAll('_', ' ')}</li>)}</ul>}
            </section>
            <section className="seller-center-card" id="seller-center-announcements">
                <h3>Shop announcements</h3>
                <form onSubmit={(event) => void createAnnouncement(event)}>
                    <label>Title<input required maxLength={160} value={announcementTitle} onChange={(event) => setAnnouncementTitle(event.target.value)} /></label>
                    <label>Message<textarea required maxLength={4000} rows={4} value={announcementMessage} onChange={(event) => setAnnouncementMessage(event.target.value)} /></label>
                    <button className="primary-button" type="submit" disabled={saving || !announcementTitle.trim() || !announcementMessage.trim()}>{saving ? 'Publishing…' : 'Publish announcement'}</button>
                </form>
                <ul className="seller-center-record-list">{overview?.announcements.map((item) => <li key={item.id}><strong>{item.title}</strong><span>{item.publication_status}</span>{item.publication_status === 'DRAFT' && <button type="button" disabled={saving} onClick={() => void publishAnnouncement(item.id)}>Publish</button>}</li>)}</ul>
            </section>
            <section className="seller-center-card" id="seller-center-vouchers">
                <h3>Seller vouchers</h3>
                <form onSubmit={(event) => void createVoucher(event)}>
                    <label>Code<input required minLength={4} maxLength={40} pattern="[A-Za-z0-9_-]+" value={voucher.code} onChange={(event) => setVoucher({ ...voucher, code: event.target.value })} /></label>
                    <label>Discount type<select value={voucher.discount_type} onChange={(event) => setVoucher({ ...voucher, discount_type: event.target.value })}><option value="PERCENT">Percent</option><option value="FIXED">Fixed amount (PHP)</option></select></label>
                    <label>Discount value<input required type="number" min="0.01" step="0.01" max={voucher.discount_type === 'PERCENT' ? 100 : 1000000} value={voucher.discount_value} onChange={(event) => setVoucher({ ...voucher, discount_value: event.target.value })} /></label>
                    <label>Minimum order (PHP)<input type="number" min="0" step="0.01" value={voucher.minimum_order_amount} onChange={(event) => setVoucher({ ...voucher, minimum_order_amount: event.target.value })} /></label>
                    <label>Maximum discount (PHP)<input type="number" min="0.01" step="0.01" value={voucher.maximum_discount} onChange={(event) => setVoucher({ ...voucher, maximum_discount: event.target.value })} /></label>
                    <label>Redemption limit<input type="number" min="1" step="1" value={voucher.redemption_limit} onChange={(event) => setVoucher({ ...voucher, redemption_limit: event.target.value })} /></label>
                    <label>Starts<input required type="datetime-local" value={voucher.starts_at} onChange={(event) => setVoucher({ ...voucher, starts_at: event.target.value })} /></label>
                    <label>Expires<input required type="datetime-local" value={voucher.expires_at} onChange={(event) => setVoucher({ ...voucher, expires_at: event.target.value })} /></label>
                    <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create voucher'}</button>
                </form>
                <ul className="seller-center-record-list">{overview?.vouchers.map((item) => <li key={item.id}><strong>{item.code}</strong><span>{item.discount_type === 'PERCENT' ? `${item.discount_value}%` : `₱${item.discount_value}`}</span><button type="button" disabled={saving} onClick={() => void changeVoucherStatus(item)}>{item.status === 'ACTIVE' ? 'Pause' : 'Activate'}</button></li>)}</ul>
            </section>
        </div> : <section className="seller-center-card seller-center-closure" id="seller-center-closure">
            <h3>Request shop closure</h3>
            <p>Closure requires recent password confirmation and administrator review. Existing orders and transaction history are preserved.</p>
            {overview?.shop_status === 'CLOSED' && <p className="seller-center-closure-status" role="status">This shop is closed. Existing account and transaction records remain available.</p>}
            {overview?.closure_request && <div className="seller-center-closure-status"><strong>{overview.closure_request.status === 'PENDING' ? 'Request under review' : `Request ${overview.closure_request.status.toLowerCase()}`}</strong><p>{overview.closure_request.seller_reason}</p>{overview.closure_request.review_reason && <p>Admin: {overview.closure_request.review_reason}</p>}</div>}
            {overview?.shop_status !== 'CLOSED' && overview?.closure_request?.status !== 'PENDING' && <form onSubmit={(event) => void requestClosure(event)}>
                <label>Current password<input type="password" autoComplete="current-password" required value={closure.password} onChange={(event) => setClosure({ ...closure, password: event.target.value })} /></label>
                <label>Reason<textarea required minLength={10} maxLength={2000} rows={4} value={closure.reason} onChange={(event) => setClosure({ ...closure, reason: event.target.value })} /></label>
                <button className="seller-center-danger-button" type="submit" disabled={saving}>{saving ? 'Submitting…' : 'Request shop closure'}</button>
            </form>}
        </section>}
    </section>;
}
