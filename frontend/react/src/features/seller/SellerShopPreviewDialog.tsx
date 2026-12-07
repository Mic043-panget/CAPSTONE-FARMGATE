import React from 'react';
import api from '../../lib/api';
import type { Listing } from '../../shared/types';

type ShopPreview = {
    seller: {
        id: number;
        name: string;
        shop_name: string | null;
        business_name: string | null;
        shop_image_url: string | null;
        shop_banner_url: string | null;
        shop_primary_color: string | null;
        shop_accent_color: string | null;
        is_verified: boolean;
        shop_is_public: boolean;
        verification_status: string;
    };
    listings: { data: (Listing & { preview_status: string })[]; total: number };
};

function requestErrorMessage(error: unknown): string {
    if (typeof error === 'object' && error !== null && 'userMessage' in error && typeof error.userMessage === 'string') {
        return error.userMessage;
    }

    return 'Your private shop preview could not be loaded.';
}

export function SellerShopPreviewDialog({ onClose, onError }: { onClose: () => void; onError: (message: string) => void }) {
    const [preview, setPreview] = React.useState<ShopPreview | null>(null);
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState('');

    React.useEffect(() => {
        let active = true;
        api.get<ShopPreview>('/api/seller/shop/preview')
            .then(({ data }) => {
                if (active) setPreview(data);
            })
            .catch((requestError: unknown) => {
                if (!active) return;
                const message = requestErrorMessage(requestError);
                setError(message);
                onError(message);
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => { active = false; };
    }, [onError]);

    const sellerName = preview?.seller.shop_name?.trim()
        || preview?.seller.business_name?.trim()
        || preview?.seller.name
        || 'Your farm';
    const previewStyle = {
        '--seller-shop-primary': preview?.seller.shop_primary_color || '#28573d',
        '--seller-shop-accent': preview?.seller.shop_accent_color || '#85a779',
    } as React.CSSProperties;

    return <div
        className="seller-shop-preview-backdrop"
        role="presentation"
        onMouseDown={(event) => {
            if (event.currentTarget === event.target) onClose();
        }}
    >
        <section className="seller-shop-preview-dialog" style={previewStyle} role="dialog" aria-modal="true" aria-labelledby="seller-shop-preview-title">
            <header className="seller-shop-preview-heading">
                <div>
                    <p className="eyebrow">Farmgate seller preview</p>
                    <h2 id="seller-shop-preview-title">{sellerName}</h2>
                </div>
                <button type="button" className="seller-shop-preview-close" aria-label="Close shop preview" onClick={onClose}>×</button>
            </header>
            {preview && !preview.seller.shop_is_public && <p className="seller-shop-preview-private" role="status">
                <strong>Private shop preview</strong>
                <span>Only you and authorized administrators can view this shop.</span>
            </p>}
            {loading ? <p className="seller-loading" role="status">Loading your shop preview...</p>
                : error ? <p className="seller-shop-preview-error" role="alert">{error}</p>
                    : preview && <>
                        {preview.seller.shop_banner_url && <div className="seller-shop-preview-banner"><img src={preview.seller.shop_banner_url} alt="" /></div>}
                        <div className="seller-shop-preview-summary">
                            <span className="seller-shop-preview-avatar">
                                {preview.seller.shop_image_url
                                    ? <img src={preview.seller.shop_image_url} alt="" />
                                    : sellerName.slice(0, 1).toUpperCase()}
                            </span>
                            <div>
                                <strong>{preview.listings.total} {preview.listings.total === 1 ? 'listing' : 'listings'}</strong>
                                <span>Verification: {preview.seller.verification_status.replaceAll('_', ' ').toLowerCase()}</span>
                            </div>
                        </div>
                        {preview.listings.data.length
                            ? <div className="seller-shop-preview-list">
                                {preview.listings.data.map((listing) => <article key={listing.id}>
                                    {listing.images[0] && <img src={listing.images[0].url} alt={listing.images[0].alt_text ?? listing.name} />}
                                    <div>
                                        <strong>{listing.name}</strong>
                                        <span>{listing.category.name} · {listing.preview_status.replaceAll('_', ' ').toLowerCase()}</span>
                                    </div>
                                </article>)}
                            </div>
                            : <p className="seller-shop-preview-empty">Your shop has no active or draft livestock listings yet.</p>}
                    </>}
        </section>
    </div>;
}
