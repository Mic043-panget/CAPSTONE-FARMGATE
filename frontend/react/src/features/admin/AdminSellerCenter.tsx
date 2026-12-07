import React from 'react';
import api, { initializeCsrf } from '../../lib/api';

type ClosureRequest = {
    id: number;
    seller_id: number;
    seller_name: string;
    seller_email: string;
    status: string;
    seller_reason: string;
    outstanding_orders_at_request: number;
    pending_payouts_at_request: number;
    open_disputes_at_request: number;
    requested_at: string;
};

export function AdminSellerCenter({ onError }: { onError: (message: string) => void }) {
    const [requests, setRequests] = React.useState<ClosureRequest[]>([]);
    const [reviewReasons, setReviewReasons] = React.useState<Record<number, string>>({});
    const [saving, setSaving] = React.useState(false);

    const load = React.useCallback(async () => {
        try {
            const closuresResponse = await api.get<{ closure_requests: ClosureRequest[] }>('/api/admin/seller-closure-requests');
            setRequests(closuresResponse.data.closure_requests);
        } catch (error: any) {
            onError(error.userMessage ?? error.response?.data?.message ?? 'Seller Center administration could not be loaded.');
        }
    }, [onError]);

    React.useEffect(() => { void load(); }, [load]);

    async function decide(requestId: number, status: 'APPROVED' | 'REJECTED') {
        const reason = reviewReasons[requestId]?.trim() ?? '';
        if (reason.length < 5) {
            onError('Enter an administrator review reason of at least five characters.');
            return;
        }
        setSaving(true);
        try {
            await initializeCsrf();
            await api.post(`/api/admin/seller-closure-requests/${requestId}/decision`, { status, reason });
            await load();
        } catch (error: any) {
            onError(error.userMessage ?? error.response?.data?.message ?? 'Closure request could not be reviewed.');
        } finally {
            setSaving(false);
        }
    }

    return <section className="admin-seller-center" aria-labelledby="admin-seller-center-title">
        <p className="eyebrow">Seller governance</p>
        <h2 id="admin-seller-center-title">Seller Center</h2>
        <div className="admin-seller-closure-list">
            {requests.length === 0 ? <p>No shop closure requests are awaiting review.</p> : requests.map((request) => <article className="admin-seller-closure-card" key={request.id}>
                <header><div><h3>{request.seller_name}</h3><p>{request.seller_email}</p></div><span className="status-pill">{request.status}</span></header>
                <p>{request.seller_reason}</p>
                <dl><div><dt>Active orders at request</dt><dd>{request.outstanding_orders_at_request}</dd></div><div><dt>Pending payouts</dt><dd>{request.pending_payouts_at_request}</dd></div><div><dt>Open disputes</dt><dd>{request.open_disputes_at_request}</dd></div></dl>
                <label>Administrator review reason<textarea minLength={5} maxLength={2000} required rows={3} value={reviewReasons[request.id] ?? ''} onChange={(event) => setReviewReasons((current) => ({ ...current, [request.id]: event.target.value }))} /></label>
                <div className="admin-seller-closure-actions">
                    <button type="button" disabled={saving} onClick={() => void decide(request.id, 'REJECTED')}>Reject request</button>
                    <button type="button" disabled={saving} onClick={() => void decide(request.id, 'APPROVED')}>Approve closure</button>
                </div>
            </article>)}
        </div>
    </section>;
}
