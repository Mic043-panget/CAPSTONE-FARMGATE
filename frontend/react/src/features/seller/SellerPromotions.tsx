import React from 'react';
import { LoadingSkeleton } from '../../shared/components/LoadingSkeleton';
import api, { initializeCsrf } from '../../lib/api';
import { confirmAction, showSuccess } from '../../lib/alerts';
import { Pagination } from '../../shared/components/Pagination';
import { SystemCalendar } from '../shared/SystemCalendar';
import { IMAGE_UPLOAD_HINT, imageUploadError } from '../../shared/components/ImageUploadPreview';
import { FileDropzone } from '../../shared/components/FileDropzone';
import { useFormValidation } from '../../shared/hooks/useFormValidation';
import {
    dateTimeRange,
    positiveNumber,
    required,
    validDateTime,
} from '../../shared/validation';

type EligibleListing = {
    id: number;
    name: string;
    pricing_type: 'PER_KILO' | 'PER_HEAD';
    status?: string;
    price_per_kilo?: string;
    price_per_head?: string;
};

type Promotion = {
    id: number;
    name: string;
    description: string | null;
    discount_type: 'PERCENTAGE' | 'FIXED';
    discount_value: string;
    applies_to_all: boolean;
    status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ENDED';
    starts_at: string;
    ends_at: string;
    listings: EligibleListing[];
    image_url: string | null;
};

type PromotionSummary = { active: number; scheduled: number; draft: number };
type PromotionIconName = 'tag' | 'calendar' | 'file' | 'listing' | 'discount' | 'edit' | 'play' | 'pause' | 'end' | 'delete';

function PromotionIcon({ name }: { name: PromotionIconName }) {
    const shape = name === 'tag' ? <><path d="M20 13 11 22 2 13l9-9h9v9Z" /><circle cx="16" cy="8" r="1.5" /></>
        : name === 'calendar' ? <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>
            : name === 'file' ? <><path d="M6 3h8l5 5v13H6z" /><path d="M14 3v6h5M9 14h7M9 17h7" /></>
                : name === 'listing' ? <><path d="M4 5h16M4 10h16M4 15h10M4 20h10" /><circle cx="19" cy="18" r="2" /></>
                    : name === 'discount' ? <><path d="m19 5-14 14" /><circle cx="7" cy="7" r="2" /><circle cx="17" cy="17" r="2" /></>
                        : name === 'edit' ? <><path d="m4 16.5-.8 4.3 4.3-.8L20 7.5 16.5 4 4 16.5Z" /><path d="m14.8 5.7 3.5 3.5" /></>
                            : name === 'play' ? <path d="m8 5 11 7-11 7V5Z" />
                                : name === 'pause' ? <><path d="M8 5v14M16 5v14" /></>
                                    : name === 'end' ? <rect x="5" y="5" width="14" height="14" rx="1" />
                                        : <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3" /></>;
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{shape}</svg>;
}

type PromotionForm = {
    name: string;
    description: string;
    discount_type: 'PERCENTAGE' | 'FIXED';
    discount_value: string;
    applies_to_all: boolean;
    listing_ids: number[];
    starts_at: string;
    ends_at: string;
    image: File | null;
};

const emptyForm = (): PromotionForm => ({
    name: '',
    description: '',
    discount_type: 'PERCENTAGE',
    discount_value: '',
    applies_to_all: true,
    listing_ids: [],
    starts_at: '',
    ends_at: '',
    image: null,
});

function toLocalDateTime(value: string): string {
    const date = new Date(value);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
}

function toIsoDateTime(value: string): string {
    return new Date(value).toISOString();
}

function formatPromotionDateTime(value: string): string {
    return new Date(value).toLocaleString('en-PH', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}

function errorMessage(error: any): string {
    const validation = error.response?.data?.errors;
    if (validation) return Object.values(validation).flat().join(' ');
    return error.userMessage ?? error.response?.data?.message ?? 'The promotion request could not be completed.';
}

export function SellerPromotions({ onError }: { onError: (message: string) => void }) {
    const [activeTab, setActiveTab] = React.useState<'promotions' | 'events'>(() =>
        /^#calendar\/(?:event|promotion)\/\d+$/.test(window.location.hash) ? 'events' : 'promotions',
    );
    const [clock, setClock] = React.useState(Date.now());
    const [promotions, setPromotions] = React.useState<Promotion[]>([]);
    const [page, setPage] = React.useState(1);
    const [lastPage, setLastPage] = React.useState(1);
    const [totalPromotions, setTotalPromotions] = React.useState(0);
    const [summary, setSummary] = React.useState<PromotionSummary | null>(null);
    const [listings, setListings] = React.useState<EligibleListing[]>([]);
    const [knownListings, setKnownListings] = React.useState<Record<number, EligibleListing>>({});
    const [inactiveSelectedListings, setInactiveSelectedListings] = React.useState<EligibleListing[]>([]);
    const [eligibleListingPage, setEligibleListingPage] = React.useState(1);
    const [eligibleListingsLastPage, setEligibleListingsLastPage] = React.useState(1);
    const [loading, setLoading] = React.useState(true);
    const [loadError, setLoadError] = React.useState<string | null>(null);
    const [form, setForm] = React.useState<PromotionForm | null>(null);
    const [editing, setEditing] = React.useState<number | null>(null);
    const [saving, setSaving] = React.useState(false);
    const [existingImageUrl, setExistingImageUrl] = React.useState<string | null>(null);
    const [removeExistingImage, setRemoveExistingImage] = React.useState(false);
    const [imageError, setImageError] = React.useState('');
    const [localImagePreview, setLocalImagePreview] = React.useState<string | null>(null);
    const formRef = React.useRef<HTMLFormElement>(null);
    const promotionValues = form ?? emptyForm();
    const validation = useFormValidation(promotionValues, {
        rules: {
            name: (value) => required(value, 'Promotion name'),
            discount_type: (value) => required(value, 'Discount type'),
            discount_value: (value, values) => {
                const error = positiveNumber(value, 'Discount');
                if (error) return error;
                return values.discount_type === 'PERCENTAGE' && Number(value) > 100
                    ? 'Percentage discount cannot exceed 100%.'
                    : null;
            },
            listing_ids: (value, values) => !values.applies_to_all && value.length === 0
                ? 'Select at least one active listing.'
                : null,
            starts_at: (value) => validDateTime(value, 'Start date and time'),
            ends_at: (value, values) => {
                const endError = validDateTime(value, 'End date and time');
                if (endError) return endError;
                if (validDateTime(values.starts_at, 'Start date and time')) return null;
                return dateTimeRange(values.starts_at, value) ?? null;
            },
            image: (value) => value ? imageUploadError(value) : null,
        },
        fieldNameMap: {
            'listing_ids.0': 'listing_ids',
        },
        dependencies: {
            discount_type: ['discount_value'],
            applies_to_all: ['listing_ids'],
            starts_at: ['ends_at'],
            ends_at: ['starts_at'],
        },
        formRef,
    });

    React.useEffect(() => {
        const syncTabWithHash = () => {
            if (/^#calendar\/(?:event|promotion)\/\d+$/.test(window.location.hash)) {
                setActiveTab('events');
            }
        };
        window.addEventListener('hashchange', syncTabWithHash);
        return () => window.removeEventListener('hashchange', syncTabWithHash);
    }, []);

    const reload = React.useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const [promotionResponse, listingResponse] = await Promise.all([
                api.get<{ promotions: { data: Promotion[]; last_page: number; total: number }; summary: PromotionSummary }>('/api/seller/promotions', { params: { page } }),
                api.get<{ listings: { data: EligibleListing[]; last_page: number } }>('/api/seller/promotions/eligible-listings', { params: { page: eligibleListingPage } }),
            ]);
            setPromotions(promotionResponse.data.promotions.data);
            setLastPage(promotionResponse.data.promotions.last_page);
            setTotalPromotions(promotionResponse.data.promotions.total);
            setSummary(promotionResponse.data.summary);
            setListings(listingResponse.data.listings.data);
            setKnownListings((current) => ({
                ...current,
                ...Object.fromEntries(promotionResponse.data.promotions.data.flatMap((promotion) => promotion.listings).map((listing) => [listing.id, listing])),
                ...Object.fromEntries(listingResponse.data.listings.data.map((listing) => [listing.id, listing])),
            }));
            setEligibleListingsLastPage(listingResponse.data.listings.last_page);
        } catch (error) {
            setLoadError(errorMessage(error));
        } finally {
            setLoading(false);
        }
    }, [eligibleListingPage, onError, page]);

    React.useEffect(() => { void reload(); }, [reload]);

    React.useEffect(() => {
        const timer = window.setInterval(() => setClock(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);

    React.useEffect(() => {
        if (!localImagePreview) return;
        return () => URL.revokeObjectURL(localImagePreview);
    }, [localImagePreview]);

    function beginEdit(promotion: Promotion) {
        validation.resetValidation();
        setEditing(promotion.id);
        setInactiveSelectedListings(promotion.listings.filter((listing) => listing.status !== 'ACTIVE'));
        setForm({
            name: promotion.name,
            description: promotion.description ?? '',
            discount_type: promotion.discount_type,
            discount_value: promotion.discount_value,
            applies_to_all: promotion.applies_to_all,
            listing_ids: promotion.listings.map((listing) => listing.id),
            starts_at: toLocalDateTime(promotion.starts_at),
            ends_at: toLocalDateTime(promotion.ends_at),
            image: null,
        });
        setExistingImageUrl(promotion.image_url);
        setRemoveExistingImage(false);
        setImageError('');
        setLocalImagePreview(null);
    }

    function clearPromotionForm() {
        validation.resetValidation();
        setForm(null);
        setEditing(null);
        setExistingImageUrl(null);
        setRemoveExistingImage(false);
        setImageError('');
        setLocalImagePreview(null);
    }

    function beginCreate() {
        clearPromotionForm();
        setInactiveSelectedListings([]);
        setForm(emptyForm());
    }

    function selectPromotionImage(file: File | null) {
        if (!file) return;
        const validationError = imageUploadError(file);
        if (validationError) {
            setImageError(validationError);
            validation.setFieldError('image', validationError);
            return;
        }
        validation.markFieldChanged('image');
        setImageError('');
        setLocalImagePreview(URL.createObjectURL(file));
        setRemoveExistingImage(false);
        updateForm('image', file);
    }

    function removePromotionImage() {
        setLocalImagePreview(null);
        if (form?.image) {
            updateForm('image', null);
            setRemoveExistingImage(false);
        } else if (existingImageUrl) {
            setRemoveExistingImage(true);
        }
        setImageError('');
    }

    async function save(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!form) return;
        if (!validation.validateForm().isValid) return;
        const submittedValues = { ...form };
        setSaving(true);
        try {
            await initializeCsrf();
            const payload = new FormData();
            payload.append('name', form.name);
            payload.append('description', form.description);
            payload.append('discount_type', form.discount_type);
            payload.append('discount_value', form.discount_value);
            payload.append('applies_to_all', form.applies_to_all ? '1' : '0');
            payload.append('starts_at', toIsoDateTime(form.starts_at));
            payload.append('ends_at', toIsoDateTime(form.ends_at));
            payload.append('remove_image', removeExistingImage ? '1' : '0');
            if (!form.applies_to_all) form.listing_ids.forEach((id) => payload.append('listing_ids[]', String(id)));
            if (form.image) payload.append('image', form.image);
            if (editing) {
                payload.append('_method', 'PUT');
                await api.post(`/api/seller/promotions/${editing}`, payload);
            } else {
                await api.post('/api/seller/promotions', payload);
            }
            setPage(1);
            validation.resetValidation();
            clearPromotionForm();
            showSuccess(editing ? 'Promotion updated.' : 'Draft promotion saved.');
            if (page === 1) await reload();
        } catch (requestError: any) {
            const fallbackMessage = errorMessage(requestError);
            const appliedErrors = validation.applyBackendErrors(
                requestError.response?.data?.errors,
                submittedValues,
                fallbackMessage,
            );
            if (appliedErrors.formMessage) onError(appliedErrors.formMessage);
            else if (appliedErrors.mappedFields.length === 0) onError(fallbackMessage);
        } finally {
            setSaving(false);
        }
    }

    async function transition(promotion: Promotion, action: 'activate' | 'pause' | 'end' | 'delete') {
        const confirmed = await confirmAction({
            title: action === 'end' ? 'End this promotion?' : action === 'delete' ? 'Delete this draft?' : `${action === 'activate' ? (promotion.status === 'PAUSED' ? 'Resume' : 'Activate') : 'Pause'} this promotion?`,
            text: action === 'end' ? 'It will no longer apply to buyers.' : 'This change will be saved to your promotion.',
            confirmText: action === 'end' ? 'End promotion' : action === 'delete' ? 'Delete draft' : action === 'activate' ? 'Continue' : 'Pause promotion',
        });
        if (!confirmed) return;
        try {
            await initializeCsrf();
            if (action === 'delete') await api.delete(`/api/seller/promotions/${promotion.id}`);
            else await api.post(`/api/seller/promotions/${promotion.id}/${action}`);
            showSuccess(action === 'delete' ? 'Draft promotion deleted.' : `Promotion ${action === 'activate' ? 'activated' : action === 'end' ? 'ended' : 'paused'}.`);
            await reload();
        } catch (error) {
            onError(errorMessage(error));
        }
    }

    function updateForm<K extends keyof PromotionForm>(key: K, value: PromotionForm[K]) {
        validation.markFieldChanged(key);
        setForm((current) => current ? { ...current, [key]: value } : current);
    }

    function previewPrice(listing: EligibleListing): { original: number; discounted: number; savings: number } {
        const originalCents = Math.round(Number(listing.pricing_type === 'PER_KILO' ? listing.price_per_kilo : listing.price_per_head) * 100);
        const discount = Number(form?.discount_value ?? 0);
        const discountCents = form?.discount_type === 'PERCENTAGE'
            ? Math.round(originalCents * discount / 100)
            : Math.round(discount * 100);
        const discountedCents = Math.max(0, originalCents - discountCents);
        return { original: originalCents / 100, discounted: discountedCents / 100, savings: (originalCents - discountedCents) / 100 };
    }

    const selectedPreviewListings = form?.applies_to_all
        ? listings
        : [...new Map(
            [...Object.values(knownListings), ...inactiveSelectedListings]
                .filter((listing) => form?.listing_ids.includes(listing.id))
                .map((listing) => [listing.id, listing]),
        ).values()];

    return <>
        <nav className="seller-promotion-tabs" role="group" aria-label="Seller promotions area">
            <button type="button" aria-pressed={activeTab === 'promotions'} className={activeTab === 'promotions' ? 'active' : ''} onClick={() => setActiveTab('promotions')}>Promotions</button>
            <button type="button" aria-pressed={activeTab === 'events'} className={activeTab === 'events' ? 'active' : ''} onClick={() => setActiveTab('events')}>Events</button>
        </nav>
        {activeTab === 'events' ? <SystemCalendar role="SELLER" onError={onError} /> : <>
        <div className="seller-promotion-summary" aria-label="Promotion summary">
            {([
                { key: 'active', label: 'Active promotions', icon: 'tag', tone: 'active' },
                { key: 'scheduled', label: 'Scheduled', icon: 'calendar', tone: 'scheduled' },
                { key: 'draft', label: 'Draft', icon: 'file', tone: 'draft' },
            ] as const).map((item) => <article className={`seller-promotion-summary-card seller-promotion-summary-card--${item.tone}`} key={item.key}>
                <span className="seller-promotion-summary-icon"><PromotionIcon name={item.icon} /></span>
                <span><span className="seller-promotion-summary-label">{item.label}</span><strong>{loading ? '—' : summary?.[item.key] ?? '—'}</strong></span>
            </article>)}
        </div>
        <section className="seller-work-section seller-promotions-panel" aria-labelledby="seller-promotions-title">
        <div className="seller-promotion-panel-heading">
            <div><p className="eyebrow">Offers &amp; discounts</p><h2 id="seller-promotions-title">Promotions</h2><p>Create date-bounded discounts for eligible active listings. Overlapping promotions cannot share a listing.</p></div>
            <div className="seller-promotion-panel-actions">
                {!loading && !loadError && <span className="seller-promotion-total">{totalPromotions} total promotions</span>}
                <button className="seller-inline-action" type="button" onClick={() => form ? clearPromotionForm() : beginCreate()}>{form ? 'Close form' : <><PromotionIcon name="tag" />Create promotion</>}</button>
            </div>
        </div>
        {form && <form ref={formRef} className="seller-promotion-form" noValidate onSubmit={save}>
            <label>Promotion name<input name="name" required maxLength={120} value={form.name} onChange={(event) => updateForm('name', event.target.value)} aria-invalid={Boolean(validation.errors.name)} aria-describedby={validation.errors.name ? 'seller-promotion-name-error' : undefined} />{validation.errors.name && <span id="seller-promotion-name-error" className="field-error" role="status">{validation.errors.name}</span>}</label>
            <label>Description <span>(optional)</span><textarea name="description" maxLength={2000} value={form.description} onChange={(event) => updateForm('description', event.target.value)} aria-invalid={Boolean(validation.errors.description)} aria-describedby={validation.errors.description ? 'seller-promotion-description-error' : undefined} />{validation.errors.description && <span id="seller-promotion-description-error" className="field-error" role="status">{validation.errors.description}</span>}</label>
            <section className="seller-promotion-image-field" aria-labelledby="seller-promotion-image-heading" data-validation-name="image" tabIndex={-1} aria-invalid={Boolean(validation.errors.image)}>
                <h3 id="seller-promotion-image-heading">Promotion image <span>(optional, {IMAGE_UPLOAD_HINT})</span></h3>
                <FileDropzone label="Promotion image" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" onFiles={(files) => selectPromotionImage(files[0] ?? null)} helperText="Choose an image to upload. Selecting another image replaces the current selection." />
                {(imageError || validation.errors.image) && <p id="seller-promotion-image-error" className="seller-promotion-image-error" role="alert">{imageError || validation.errors.image}</p>}
                {(localImagePreview || (existingImageUrl && !removeExistingImage)) && <div className="seller-promotion-image-preview">
                    <img src={localImagePreview ?? existingImageUrl ?? undefined} alt="Promotion image preview" />
                    <button className="seller-table-action seller-promotion-remove-image" type="button" onClick={() => { validation.markFieldChanged('image'); removePromotionImage(); }}>Remove image</button>
                </div>}
                {removeExistingImage && <p role="status">The saved image will be removed when you save.</p>}
            </section>
            <div className="seller-promotion-fields">
                <label>Discount type<select name="discount_type" value={form.discount_type} onChange={(event) => updateForm('discount_type', event.target.value as PromotionForm['discount_type'])} aria-invalid={Boolean(validation.errors.discount_type)} aria-describedby={validation.errors.discount_type ? 'seller-promotion-discount-type-error' : undefined}><option value="PERCENTAGE">Percentage</option><option value="FIXED">Fixed amount (PHP)</option></select>{validation.errors.discount_type && <span id="seller-promotion-discount-type-error" className="field-error" role="status">{validation.errors.discount_type}</span>}</label>
                <label>{form.discount_type === 'PERCENTAGE' ? 'Discount (%)' : 'Discount (PHP)'}<input name="discount_value" type="number" min="0.01" max={form.discount_type === 'PERCENTAGE' ? 100 : undefined} step="0.01" required value={form.discount_value} onChange={(event) => updateForm('discount_value', event.target.value)} aria-invalid={Boolean(validation.errors.discount_value)} aria-describedby={validation.errors.discount_value ? 'seller-promotion-discount-error' : undefined} />{validation.errors.discount_value && <span id="seller-promotion-discount-error" className="field-error" role="status">{validation.errors.discount_value}</span>}</label>
            </div>
            <fieldset data-validation-name="listing_ids" tabIndex={-1} aria-invalid={Boolean(validation.errors.listing_ids ?? validation.errors.applies_to_all)}><legend>Livestock listing scope</legend>
                <label className="seller-promotion-radio"><input name="applies_to_all" type="radio" checked={form.applies_to_all} onChange={() => updateForm('applies_to_all', true)} aria-invalid={Boolean(validation.errors.applies_to_all)} /> All eligible active listings</label>
                <label className="seller-promotion-radio"><input name="applies_to_all" type="radio" checked={!form.applies_to_all} onChange={() => updateForm('applies_to_all', false)} aria-invalid={Boolean(validation.errors.applies_to_all)} /> Selected active listings</label>
                {!form.applies_to_all && <><div className="seller-promotion-listings">{inactiveSelectedListings.filter((listing) => form.listing_ids.includes(listing.id)).map((listing) => <label key={listing.id}><input name="listing_ids" type="checkbox" checked onChange={() => updateForm('listing_ids', form.listing_ids.filter((id) => id !== listing.id))} />{listing.name} <small>Unavailable — deselect to continue</small></label>)}{listings.length ? listings.map((listing) => <label key={listing.id}><input name="listing_ids" type="checkbox" checked={form.listing_ids.includes(listing.id)} onChange={(event) => updateForm('listing_ids', event.target.checked ? [...form.listing_ids, listing.id] : form.listing_ids.filter((id) => id !== listing.id))} />{listing.name} <small>PHP {Number(listing.pricing_type === 'PER_KILO' ? listing.price_per_kilo : listing.price_per_head).toLocaleString()} / {listing.pricing_type === 'PER_KILO' ? 'kg' : 'head'}</small></label>) : <p>No eligible active listings.</p>}</div><Pagination page={eligibleListingPage} lastPage={eligibleListingsLastPage} onChange={setEligibleListingPage} /></>}
                {(validation.errors.listing_ids || validation.errors.applies_to_all) && <p className="field-error" role="status">{validation.errors.listing_ids ?? validation.errors.applies_to_all}</p>}
            </fieldset>
            <section className="seller-promotion-preview" aria-labelledby="seller-promotion-preview-title">
                <h3 id="seller-promotion-preview-title">Included livestock listings and price preview</h3>
                {form.applies_to_all && <p>All eligible active listings are included. The preview below shows the currently loaded page; the promotion applies to all eligible listings, including other pages.</p>}
                {!form.applies_to_all && !selectedPreviewListings.length && <p>Select at least one active livestock listing to preview its discounted price.</p>}
                {selectedPreviewListings.length > 0 && <div className="seller-promotion-preview-list">
                    {selectedPreviewListings.map((listing) => {
                        const preview = previewPrice(listing);
                        return <p key={listing.id}><strong>{listing.name}</strong><span>{preview.original.toLocaleString('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 })} → {preview.discounted.toLocaleString('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 })} / {listing.pricing_type === 'PER_KILO' ? 'kg' : 'head'}</span><small>Save {preview.savings.toLocaleString('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 })} per unit</small></p>;
                    })}
                </div>}
            </section>
            <div className="seller-promotion-fields">
                <label>Starts at<input name="starts_at" type="datetime-local" required value={form.starts_at} onChange={(event) => updateForm('starts_at', event.target.value)} aria-invalid={Boolean(validation.errors.starts_at)} aria-describedby={validation.errors.starts_at ? 'seller-promotion-start-error' : undefined} />{validation.errors.starts_at && <span id="seller-promotion-start-error" className="field-error" role="status">{validation.errors.starts_at}</span>}</label>
                <label>Ends at<input name="ends_at" type="datetime-local" required value={form.ends_at} onChange={(event) => updateForm('ends_at', event.target.value)} aria-invalid={Boolean(validation.errors.ends_at)} aria-describedby={validation.errors.ends_at ? 'seller-promotion-end-error' : undefined} />{validation.errors.ends_at && <span id="seller-promotion-end-error" className="field-error" role="status">{validation.errors.ends_at}</span>}</label>
            </div>
            <div className="seller-promotion-form-actions"><button className="seller-inline-action" type="submit" disabled={saving || Boolean(imageError || validation.errors.image)}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Save as draft'}</button><button className="seller-table-action" type="button" onClick={() => { validation.resetValidation(); clearPromotionForm(); }}>Cancel</button></div>
        </form>}
        {loading ? <LoadingSkeleton variant="cards" count={3} label="Loading seller promotions" /> : loadError ? <div className="seller-promotion-load-error">
            <p role="alert">{loadError}</p>
            <button type="button" className="seller-table-action" onClick={() => void reload()}>Try again</button>
        </div> : promotions.length ? <div className="seller-promotion-list">{promotions.map((promotion) => {
            const expired = new Date(promotion.ends_at).getTime() <= clock;
            const scheduled = new Date(promotion.starts_at).getTime() > clock;
            const status = promotion.status === 'DRAFT' ? 'DRAFT' : expired ? 'ENDED' : promotion.status === 'ACTIVE' ? scheduled ? 'SCHEDULED' : 'ACTIVE' : promotion.status;
            const discountLabel = promotion.discount_type === 'PERCENTAGE'
                ? `${Number(promotion.discount_value).toLocaleString('en-PH', { maximumFractionDigits: 2 })}% off`
                : `₱${Number(promotion.discount_value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} off`;
            const listingDescription = promotion.applies_to_all
                ? 'All eligible active listings'
                : promotion.listings.map((listing) => listing.name).join(', ') || 'Selected active listings';
            return <article className="seller-promotion-card" key={promotion.id}>
                <div className="seller-promotion-card-image-wrap">
                    {promotion.image_url
                        ? <img className="seller-promotion-card-image" src={promotion.image_url} alt={`${promotion.name} promotion`} loading="lazy" />
                        : <span className="seller-promotion-card-image-placeholder"><PromotionIcon name="tag" /><small>Promotion image</small></span>}
                    <span className="seller-promotion-discount-badge">{discountLabel}</span>
                </div>
                <div className="seller-promotion-card-content">
                    <div className="seller-promotion-card-heading">
                        <h3>{promotion.name}</h3>
                        <span className={`status-pill status-${status.toLowerCase()} seller-promotion-status`}>{status}</span>
                    </div>
                    <p className="seller-promotion-description">{promotion.description || 'No description provided.'}</p>
                    <div className="seller-promotion-details">
                        <div className="seller-promotion-detail">
                            <PromotionIcon name="listing" />
                            <span><small>Listing</small><strong>{listingDescription}</strong></span>
                        </div>
                        <div className="seller-promotion-detail">
                            <PromotionIcon name="calendar" />
                            <span><small>Schedule</small><strong>{formatPromotionDateTime(promotion.starts_at)} – {formatPromotionDateTime(promotion.ends_at)}</strong></span>
                        </div>
                        <div className="seller-promotion-detail">
                            <PromotionIcon name="discount" />
                            <span><small>Discount</small><strong>{discountLabel}</strong></span>
                        </div>
                    </div>
                </div>
                <div className="seller-promotion-actions">
                    {['DRAFT', 'PAUSED', 'ACTIVE'].includes(promotion.status) && !expired && <button type="button" className="seller-promotion-action seller-promotion-action--primary" onClick={() => beginEdit(promotion)}><PromotionIcon name="edit" />Edit</button>}
                    {['DRAFT', 'PAUSED'].includes(promotion.status) && <button type="button" className="seller-promotion-action" onClick={() => void transition(promotion, 'activate')}><PromotionIcon name="play" />{promotion.status === 'PAUSED' ? 'Resume' : 'Activate'}</button>}
                    {promotion.status === 'ACTIVE' && !expired && <button type="button" className="seller-promotion-action" onClick={() => void transition(promotion, 'pause')}><PromotionIcon name="pause" />Pause</button>}
                    {['ACTIVE', 'PAUSED'].includes(promotion.status) && <button type="button" className="seller-promotion-action" onClick={() => void transition(promotion, 'end')}><PromotionIcon name="end" />End</button>}
                    {promotion.status === 'DRAFT' && <button type="button" className="seller-promotion-action seller-promotion-action--danger" onClick={() => void transition(promotion, 'delete')}><PromotionIcon name="delete" />Delete draft</button>}
                </div>
            </article>;
        })}</div> : <div className="seller-promotion-empty"><PromotionIcon name="file" /><strong>No promotions yet</strong><p>Create a draft to prepare an offer for your active listings.</p></div>}
        {!loading && !loadError && <Pagination page={page} lastPage={lastPage} onChange={setPage} />}
        </section>
        </>}
    </>;
}
