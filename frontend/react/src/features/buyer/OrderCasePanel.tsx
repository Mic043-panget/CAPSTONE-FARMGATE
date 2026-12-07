import React from 'react';
import api, { initializeCsrf } from '../../lib/api';
import { showSuccess } from '../../lib/alerts';
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGE_UPLOAD_BYTES } from '../../shared/components/ImageUploadPreview';
import { FileDropzone } from '../../shared/components/FileDropzone';
import { PrivateFileViewer } from '../shared/PrivateFileViewer';
import { PrivateMediaList } from '../shared/PrivateMediaList';
import { compressEvidenceImage } from '../../shared/imageCompression';

type FeedbackForm = 'review' | 'complaint' | 'return' | null;
const ratingLabels: Record<number, string> = {
    1: 'Very poor',
    2: 'Poor',
    3: 'Fair',
    4: 'Good',
    5: 'Excellent',
};
const caseReasons = [
    'Animal arrived injured or unwell',
    'Wrong animal or breed delivered',
    'Animal was not included in the delivery',
    'Animal’s description or listing was inaccurate',
    'Delivery issue',
    'Other',
];
const MAX_MEDIA_COUNT = 5;
const MAX_MEDIA_SIZE = 20 * 1024 * 1024;
const SUPPORTED_MEDIA_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'video/mp4',
    'video/quicktime',
    'video/webm',
]);
const SUPPORTED_MEDIA_EXTENSIONS = /\.(jpe?g|png|webp|mp4|mov|webm)$/i;

type OrderCaseItem = {
    id: number;
    quantity: number;
    unit_price: string;
    pricing_type: 'PER_HEAD' | 'PER_KILO';
    listing?: {
        id: number;
        name: string;
        category?: { name: string } | null;
        images?: { url: string; alt_text?: string | null }[];
    } | null;
};

type CaseOrder = {
    id: number;
    order_reference: string;
    status: string;
    updated_at: string;
    status_history?: { to_status: string; created_at: string }[];
    fulfillment?: { buyer_can_report_issue?: boolean } | null;
    items: OrderCaseItem[];
};

type Media = { id: number; mime_type: string; original_name: string; url: string };
type CaseMessage = { id: number; sender_id: number; sender?: { name: string }; message: string; created_at: string; media_files?: Media[] };
type OrderCase = {
    id: number;
    case_reference: string;
    case_type: 'COMPLAINT' | 'RETURN_REFUND';
    reason: string;
    other_reason?: string | null;
    description: string;
    status: string;
    refund_status: string;
    payout_evidence_url?: string | null;
    requested_amount?: string | null;
    approved_refund_amount?: string | null;
    resolution_reason?: string | null;
    return_method?: string | null;
    requested_items?: { name: string; quantity: number; requested_amount: number }[];
    seller_response_deadline?: string | null;
    escalated_at?: string | null;
    created_at: string;
    order?: { order_reference: string };
    status_history?: { to_status: string; reason?: string; created_at: string }[];
    evidence_media?: Media[];
    messages?: CaseMessage[];
};
type BuyerReview = { order_id: number; listing_id: number | null; status: string; rating: number; comment: string | null; media?: Media[] };

function MediaPicker({ files, onChange, onError, onCompressionChange }: {
    files: File[];
    onChange: (files: File[]) => void;
    onError: (message: string) => void;
    onCompressionChange: (compressing: boolean) => void;
}) {
    const [previews, setPreviews] = React.useState<{ file: File; url: string }[]>([]);
    const [compressing, setCompressing] = React.useState(false);
    const [fileErrors, setFileErrors] = React.useState<{ fileName: string; message: string }[]>([]);
    const compressionInProgress = React.useRef(false);
    React.useEffect(() => {
        const next = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
        setPreviews(next);
        return () => next.forEach((preview) => URL.revokeObjectURL(preview.url));
    }, [files]);

    async function selectFiles(selected: File[]) {
        setFileErrors([]);
        if (compressionInProgress.current) {
            onError('Wait for the selected images to finish optimizing before adding more files.');
            return;
        }
        const invalidType = selected.find((file) => file.type
            ? !SUPPORTED_MEDIA_TYPES.has(file.type)
            : !SUPPORTED_MEDIA_EXTENSIONS.test(file.name));
        const isImage = (file: File) => ACCEPTED_IMAGE_TYPES.includes(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name);
        const isVideo = (file: File) => file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name);
        const tooLargeImage = selected.find((file) => isImage(file) && file.size > MAX_IMAGE_UPLOAD_BYTES);
        const tooLargeVideo = selected.find((file) => isVideo(file) && file.size > MAX_MEDIA_SIZE);
        if (invalidType) {
            const message = 'Choose JPEG, PNG, WebP, MP4, QuickTime, or WebM files only.';
            setFileErrors([{ fileName: invalidType.name, message }]);
            onError(message);
            return;
        }
        if (tooLargeImage) {
            const message = 'Images must be 10 MB or smaller before optimization.';
            setFileErrors([{ fileName: tooLargeImage.name, message }]);
            onError(message);
            return;
        }
        if (tooLargeVideo) {
            const message = 'Videos must be 20 MB or smaller.';
            setFileErrors([{ fileName: tooLargeVideo.name, message }]);
            onError(message);
            return;
        }
        if (files.length + selected.length > MAX_MEDIA_COUNT) {
            const message = 'You can attach up to 5 photos or videos.';
            setFileErrors([{ fileName: selected.at(-1)?.name ?? 'Selected files', message }]);
            onError(message);
            return;
        }
        const hasImages = selected.some(isImage);
        if (!hasImages) {
            onChange([...files, ...selected]);
            return;
        }

        compressionInProgress.current = true;
        setCompressing(true);
        onCompressionChange(true);
        try {
            const results = await Promise.all(selected.map(async (file) => {
                if (!isImage(file)) return { file, error: null };
                try {
                    return { file: await compressEvidenceImage(file), error: null };
                } catch (compressionError: unknown) {
                    return {
                        file: null,
                        error: {
                            fileName: file.name,
                            message: compressionError instanceof Error
                                ? compressionError.message
                                : 'This image could not be optimized. Choose another image and try again.',
                        },
                    };
                }
            }));
            const optimized = results.flatMap((result) => result.file ? [result.file] : []);
            const errors = results.flatMap((result) => result.error ? [result.error] : []);
            if (optimized.length) onChange([...files, ...optimized]);
            if (errors.length) {
                setFileErrors(errors);
                onError(errors[0].message);
            }
        } finally {
            compressionInProgress.current = false;
            setCompressing(false);
            onCompressionChange(false);
        }
    }

    return <div className="case-media-picker">
        <div className="case-media-heading"><strong>Photos &amp; videos</strong><span>{files.length}/{MAX_MEDIA_COUNT} files</span></div>
        {compressing && <p className="case-media-progress" role="status">Optimizing selected images before upload…</p>}
        {fileErrors.length > 0 && <ul className="case-media-errors" role="alert">{fileErrors.map((error, index) => <li key={`${error.fileName}-${index}`}><strong>{error.fileName}:</strong> {error.message}</li>)}</ul>}
        <div className={`case-media-previews${files.length === 0 ? ' is-empty' : ''}`}>
            {previews.map(({ file, url }, index) => {
                const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name);
                return <figure className="case-media-preview" key={`${file.name}-${file.lastModified}-${index}`}>
                    {isVideo
                        ? <video src={url} controls aria-label={`Preview ${file.name}`} />
                        : <img src={url} alt={`Preview ${file.name}`} />}
                    {isVideo && <span className="case-media-video-indicator"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3" /></svg>Video</span>}
                    <button className="case-media-remove" type="button" aria-label={`Remove ${file.name}`} disabled={compressing} onClick={() => onChange(files.filter((_, fileIndex) => fileIndex !== index))}>×</button>
                    <figcaption><span>{file.name}</span><small>{(file.size / 1024 / 1024).toFixed(1)} MB</small></figcaption>
                </figure>;
            })}
            {files.length < MAX_MEDIA_COUNT && <FileDropzone
                label={files.length ? 'Add more' : 'Add photos or videos'}
                accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
                multiple
                disabled={compressing}
                buttonLabel="Choose files"
                className="case-media-add-tile"
                helperText="Images up to 10 MB · Videos up to 20 MB"
                icon={<>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13" r="3.5" /></svg>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3" /></svg>
                </>}
                onFiles={(selected) => void selectFiles(selected)}
            />}
        </div>
        <details className="case-media-requirements">
            <summary>Accepted formats and image optimization</summary>
            <p>JPEG, PNG, and WebP images up to 10 MB; MP4, QuickTime, and WebM videos up to 20 MB. Up to 5 files total. Photos over 2 MB are optimized in your browser before upload, then images are securely processed by Farmgate.</p>
        </details>
    </div>;
}

function SavedMedia({ files }: { files?: Media[] }) {
    return <PrivateMediaList files={files} showLabelOnMobile />;
}

export function OrderCasePanel({ order, onError, onOrderRefresh }: { order: CaseOrder; onError: (message: string) => void; onOrderRefresh?: () => void }) {
    const [reviews, setReviews] = React.useState<BuyerReview[]>([]);
    const [reviewsLoaded, setReviewsLoaded] = React.useState(false);
    const [cases, setCases] = React.useState<OrderCase[]>([]);
    const [listingId, setListingId] = React.useState('');
    const [listingError, setListingError] = React.useState('');
    const [rating, setRating] = React.useState(0);
    const [hoverRating, setHoverRating] = React.useState(0);
    const [ratingError, setRatingError] = React.useState('');
    const [comment, setComment] = React.useState('');
    const [reviewMedia, setReviewMedia] = React.useState<File[]>([]);
    const [caseType, setCaseType] = React.useState<'COMPLAINT' | 'RETURN_REFUND'>('COMPLAINT');
    const [reason, setReason] = React.useState('');
    const [otherReason, setOtherReason] = React.useState('');
    const [description, setDescription] = React.useState('');
    const [returnMethod, setReturnMethod] = React.useState<'REFUND_ONLY' | 'RETURN_AND_REFUND'>('REFUND_ONLY');
    const [selectedItems, setSelectedItems] = React.useState<Record<number, number>>({});
    const [caseMedia, setCaseMedia] = React.useState<File[]>([]);
    const [reply, setReply] = React.useState<Record<number, string>>({});
    const [replyMedia, setReplyMedia] = React.useState<Record<number, File[]>>({});
    const [reviewMediaCompressing, setReviewMediaCompressing] = React.useState(false);
    const [caseMediaCompressing, setCaseMediaCompressing] = React.useState(false);
    const [replyMediaCompressing, setReplyMediaCompressing] = React.useState<Record<number, boolean>>({});
    const [saving, setSaving] = React.useState(false);
    const [activeForm, setActiveForm] = React.useState<FeedbackForm>(null);
    const modalRef = React.useRef<HTMLElement>(null);
    const closeButtonRef = React.useRef<HTMLButtonElement>(null);
    const openerRef = React.useRef<HTMLElement | null>(null);
    const savingRef = React.useRef(saving);
    const listingSelectId = React.useId();
    const writtenReviewId = React.useId();
    const ratingDescriptionId = React.useId();
    const ratingValueId = React.useId();
    const ratingErrorId = React.useId();
    savingRef.current = saving;

    const openForm = (form: Exclude<FeedbackForm, null>, event: React.MouseEvent<HTMLButtonElement>) => {
        openerRef.current = event.currentTarget;
        if (form === 'complaint') setCaseType('COMPLAINT');
        if (form === 'return') setCaseType('RETURN_REFUND');
        setActiveForm(form);
    };

    const closeForm = () => {
        if (!saving) setActiveForm(null);
    };

    React.useEffect(() => {
        if (!activeForm) return undefined;
        closeButtonRef.current?.focus();
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                if (!savingRef.current) setActiveForm(null);
                return;
            }
            if (event.key !== 'Tab' || !modalRef.current) return;
            const focusable = Array.from(modalRef.current.querySelectorAll<HTMLElement>(
                'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
            ));
            if (!focusable.length) {
                event.preventDefault();
                modalRef.current.focus();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            openerRef.current?.focus();
        };
    }, [activeForm]);

    const load = React.useCallback(async () => {
        try {
            const [reviewResponse, caseResponse] = await Promise.all([
                api.get<{ reviews: BuyerReview[] }>('/api/buyer/reviews'),
                api.get<{ complaints: OrderCase[] }>('/api/buyer/complaints'),
            ]);
            setReviews(reviewResponse.data.reviews.filter((review) => review.order_id === order.id));
            setCases(caseResponse.data.complaints.filter((item) => item.order?.order_reference === order.order_reference));
            setReviewsLoaded(true);
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'Order feedback and cases could not be loaded.');
        }
    }, [onError, order.id, order.order_reference]);

    React.useEffect(() => { void load(); }, [load]);

    const reviewedListings = new Set(reviews.map((review) => review.listing_id).filter((id): id is number => id !== null));
    const reviewableItems = order.items.filter((item) => item.listing && !reviewedListings.has(item.listing.id));
    const completedAt = order.status_history?.filter((item) => item.to_status === 'COMPLETED').map((item) => item.created_at).sort().at(-1) ?? order.updated_at;
    const returnWindowOpen = Date.now() <= new Date(completedAt).getTime() + 7 * 24 * 60 * 60 * 1000;
    const canSubmit = order.status === 'COMPLETED';
    const hasOpenComplaint = cases.some((item) => item.case_type === 'COMPLAINT' && !['RESOLVED', 'REJECTED'].includes(item.status));
    const canOpenComplaint = canSubmit || order.fulfillment?.buyer_can_report_issue === true && !hasOpenComplaint;
    const selectedReviewItem = reviewableItems.find((item) => item.listing?.id === Number(listingId));
    const displayedRating = hoverRating || rating;

    function openReviewForm(event: React.MouseEvent<HTMLButtonElement>) {
        if (!canSubmit || !reviewsLoaded || reviewableItems.length === 0) return;
        openerRef.current = event.currentTarget;
        const onlyListing = reviewableItems.length === 1 ? reviewableItems[0].listing : null;
        setListingId(onlyListing ? String(onlyListing.id) : '');
        setListingError('');
        setRating(0);
        setHoverRating(0);
        setRatingError('');
        setActiveForm('review');
    }

    async function submitReview(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (reviewMediaCompressing) { onError('Wait for the selected images to finish optimizing before submitting.'); return; }
        if (!canSubmit) { onError('Only completed orders can be reviewed.'); return; }
        if (!listingId || !reviewableItems.some((item) => item.listing?.id === Number(listingId))) {
            setListingError('Choose an eligible livestock listing from this completed order.');
            return;
        }
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            setRatingError('Choose a rating from 1 to 5 stars.');
            return;
        }
        const body = new FormData();
        body.append('listing_id', listingId);
        body.append('rating', String(rating));
        body.append('comment', comment);
        reviewMedia.forEach((file) => body.append('media[]', file));
        setSaving(true);
        try {
            await initializeCsrf();
            await api.post(`/api/orders/${order.id}/review`, body);
            setComment('');
            setReviewMedia([]);
            setListingId('');
            setRating(0);
            setRatingError('');
            setListingError('');
            setActiveForm(null);
            showSuccess('Review submitted.');
            await load();
        } catch (requestError: any) { onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The review could not be submitted.'); }
        finally { setSaving(false); }
    }

    async function submitCase(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (caseMediaCompressing) { onError('Wait for the selected images to finish optimizing before submitting.'); return; }
        if (!reason || description.trim().length < 5) { onError('Choose a reason and describe the issue in at least 5 characters.'); return; }
        if (reason === 'Other' && !otherReason.trim()) { onError('Explain the Other reason before submitting.'); return; }
        const selected = order.items.filter((item) => (selectedItems[item.id] ?? 0) > 0);
        if (caseType === 'RETURN_REFUND' && selected.length === 0) { onError('Choose at least one livestock listing and quantity for a return or refund request.'); return; }
        const body = new FormData();
        body.append('reason', reason);
        if (reason === 'Other') body.append('other_reason', otherReason);
        body.append('description', description);
        caseMedia.forEach((file) => body.append('media[]', file));
        const endpoint = caseType === 'RETURN_REFUND' ? `/api/orders/${order.id}/return-refund` : `/api/orders/${order.id}/complaint`;
        if (caseType === 'RETURN_REFUND') {
            body.append('return_method', returnMethod);
            selected.forEach((item, index) => {
                body.append(`items[${index}][order_item_id]`, String(item.id));
                body.append(`items[${index}][quantity]`, String(selectedItems[item.id]));
            });
        }
        setSaving(true);
        try {
            await initializeCsrf();
            await api.post(endpoint, body);
            setReason('');
            setOtherReason('');
            setDescription('');
            setCaseMedia([]);
            setSelectedItems({});
            setActiveForm(null);
            showSuccess(caseType === 'RETURN_REFUND' ? 'Return/refund request sent for seller response and admin review.' : 'Complaint submitted.');
            await load();
            onOrderRefresh?.();
        } catch (requestError: any) { onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The case could not be submitted.'); }
        finally { setSaving(false); }
    }

    async function sendMessage(caseId: number) {
        if (replyMediaCompressing[caseId]) { onError('Wait for the selected images to finish optimizing before sending.'); return; }
        const message = reply[caseId]?.trim();
        if (!message) { onError('Enter a message before sending.'); return; }
        const body = new FormData();
        body.append('message', message);
        (replyMedia[caseId] ?? []).forEach((file) => body.append('media[]', file));
        try {
            await initializeCsrf();
            await api.post(`/api/cases/${caseId}/messages`, body);
            setReply((current) => ({ ...current, [caseId]: '' }));
            setReplyMedia((current) => ({ ...current, [caseId]: [] }));
            await load();
        } catch (requestError: any) { onError(requestError.userMessage ?? requestError.response?.data?.message ?? 'The message could not be sent.'); }
    }

    return <section className="order-case-panel" aria-labelledby="order-case-title">
        <div className="section-heading"><div><p className="eyebrow">After purchase</p><h2 id="order-case-title">Reviews, complaints &amp; returns</h2></div></div>
        <div className="order-case-actions" aria-label="Order feedback actions">
            <button type="button" disabled={!canSubmit || !reviewsLoaded || reviewableItems.length === 0} onClick={openReviewForm}>
                Write a Review{reviewableItems.length === 0 && canSubmit ? ' (already reviewed)' : ''}
            </button>
            <button type="button" disabled={!canOpenComplaint} onClick={(event) => openForm('complaint', event)}>{hasOpenComplaint && !canSubmit ? 'Issue under review' : 'Make a Complaint'}</button>
            <button type="button" disabled={!canSubmit || !returnWindowOpen} onClick={(event) => openForm('return', event)}>
                Request a Refund or Return{canSubmit && !returnWindowOpen ? ' (7-day window ended)' : ''}
            </button>
        </div>
        {!canSubmit && <p className="order-case-policy-note">{canOpenComplaint ? 'You may report a fulfillment issue before confirming receipt. An open issue must be resolved before you can complete the order.' : 'Reviews and complaint/return requests are available after the order is completed; report a direct-fulfillment issue while receipt confirmation is pending.'}</p>}
        {activeForm && <div className="order-case-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeForm(); }}>
            <section className="order-case-modal" ref={modalRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="order-case-modal-title">
                <header className="order-case-modal-heading">
                    <div><h2 id="order-case-modal-title">{activeForm === 'review' ? 'Write a Review' : activeForm === 'complaint' ? 'Make a Complaint' : 'Request a Refund or Return'}</h2><p className="order-case-modal-reference">Order {order.order_reference}</p></div>
                    <button ref={closeButtonRef} type="button" aria-label="Close form" disabled={saving} onClick={closeForm}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
                    </button>
                </header>
                {activeForm === 'review' ? <form className="review-form" noValidate onSubmit={submitReview}>
                    <div className="review-listing-selection">
                        {reviewableItems.length > 1 && <div className="review-listing-select">
                            <label htmlFor={listingSelectId}>Livestock listing</label>
                            <select
                                id={listingSelectId}
                                value={listingId}
                                required
                                aria-invalid={Boolean(listingError)}
                                aria-describedby={listingError ? `${listingSelectId}-error` : undefined}
                                onChange={(event) => {
                                    setListingId(event.target.value);
                                    setListingError('');
                                }}
                            >
                                <option value="">Choose a listing from this order</option>
                                {reviewableItems.map((item) => <option key={item.id} value={item.listing?.id}>{item.listing?.name}</option>)}
                            </select>
                            {listingError && <small id={`${listingSelectId}-error`} className="review-field-error" role="alert">{listingError}</small>}
                        </div>}
                        {selectedReviewItem?.listing && <article className="review-listing-card">
                            <div className="review-listing-image">
                                {selectedReviewItem.listing.images?.[0]?.url
                                    ? <img src={selectedReviewItem.listing.images[0].url} alt={selectedReviewItem.listing.images[0].alt_text ?? selectedReviewItem.listing.name} />
                                    : <span aria-hidden="true">{selectedReviewItem.listing.name.slice(0, 1).toUpperCase()}</span>}
                            </div>
                            <div className="review-listing-info">
                                <span className="review-listing-eyebrow">Livestock listing{selectedReviewItem.listing.category?.name ? ` · ${selectedReviewItem.listing.category.name}` : ''}</span>
                                <strong>{selectedReviewItem.listing.name}</strong>
                                <span className="review-listing-quantity">{selectedReviewItem.quantity.toLocaleString()} {selectedReviewItem.pricing_type === 'PER_KILO' ? 'kg purchased' : 'head purchased'}</span>
                                <span className="review-completed-badge"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 8.3 2.8 2.8 6.2-6.2" /></svg>Completed order</span>
                            </div>
                        </article>}
                    </div>

                    <fieldset className="review-rating-panel" aria-describedby={`${ratingDescriptionId} ${ratingValueId}${ratingError ? ` ${ratingErrorId}` : ''}`} aria-invalid={Boolean(ratingError)}>
                        <legend>How was your purchase?</legend>
                        <div
                            className="review-star-group"
                            onMouseLeave={() => setHoverRating(0)}
                            onBlur={(event) => {
                                const nextTarget = event.relatedTarget;
                                if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) setHoverRating(0);
                            }}
                        >
                            {[1, 2, 3, 4, 5].map((value) => <label
                                key={value}
                                className={`review-star-option${value <= displayedRating ? ' is-selected' : ''}`}
                                onMouseEnter={() => setHoverRating(value)}
                            >
                                <input
                                    className="sr-only"
                                    type="radio"
                                    name={`order-review-rating-${order.id}`}
                                    value={value}
                                    checked={rating === value}
                                    onChange={() => {
                                        setRating(value);
                                        setRatingError('');
                                    }}
                                    onFocus={() => setHoverRating(value)}
                                    aria-label={`${value} out of 5 stars — ${ratingLabels[value]}`}
                                    aria-invalid={Boolean(ratingError)}
                                    aria-describedby={ratingError ? `${ratingDescriptionId} ${ratingErrorId}` : ratingDescriptionId}
                                    required
                                />
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5-4.7-4.6 6.5-.9Z" /></svg>
                            </label>)}
                        </div>
                        <strong id={ratingDescriptionId} className="review-rating-description">{ratingLabels[displayedRating] ?? 'Select your rating'}</strong>
                        <small id={ratingValueId} className="review-rating-value">{rating > 0 ? `${rating} out of 5 stars` : 'Tap a star to rate your purchase'}</small>
                        {ratingError && <small id={ratingErrorId} className="review-field-error" role="alert">{ratingError}</small>}
                    </fieldset>

                    <div className="review-written-field">
                        <div className="review-field-heading"><label htmlFor={writtenReviewId}>Your review</label><small>Optional</small></div>
                        <textarea
                            id={writtenReviewId}
                            value={comment}
                            onChange={(event) => setComment(event.target.value)}
                            maxLength={2000}
                            rows={4}
                            placeholder="Share your experience with the livestock, seller, and overall purchase."
                        />
                        <small className="review-character-count" aria-live="polite">{comment.length}/2000</small>
                    </div>

                    <MediaPicker files={reviewMedia} onChange={setReviewMedia} onError={onError} onCompressionChange={setReviewMediaCompressing} />
                    <footer className="order-case-modal-footer"><button type="button" disabled={saving} onClick={closeForm}>Cancel</button><button type="submit" disabled={saving || reviewMediaCompressing}>{reviewMediaCompressing ? 'Optimizing photos…' : saving ? 'Submitting…' : 'Submit review'}</button></footer>
                </form> : <form onSubmit={submitCase}>
                <label>Reason<select value={reason} onChange={(event) => setReason(event.target.value)} required><option value="">Choose a reason</option>{caseReasons.map((caseReason) => <option key={caseReason}>{caseReason}</option>)}</select></label>
                {reason === 'Other' && <label>Explain the reason<textarea value={otherReason} onChange={(event) => setOtherReason(event.target.value)} maxLength={500} required /></label>}
                <label>Explain what happened<textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={5000} minLength={5} rows={4} required /></label>
                {activeForm === 'return' && <>
                    <fieldset><legend>Affected livestock and quantities</legend>{order.items.map((item) => <label key={item.id}>{item.listing?.name ?? 'Livestock listing'} ({item.pricing_type === 'PER_KILO' ? 'kg' : 'head'}) <input type="number" min={0} max={item.quantity} value={selectedItems[item.id] ?? 0} onChange={(event) => setSelectedItems((current) => ({ ...current, [item.id]: Math.max(0, Math.min(item.quantity, Number(event.target.value))) }))} /></label>)}</fieldset>
                    <label>Resolution requested<select value={returnMethod} onChange={(event) => setReturnMethod(event.target.value as 'REFUND_ONLY' | 'RETURN_AND_REFUND')}><option value="REFUND_ONLY">Refund only</option><option value="RETURN_AND_REFUND">Return the livestock and request a refund (subject to approval)</option></select></label>
                    <p className="order-case-policy-note">Requests must be submitted within 7 days after completion. Livestock amounts are shown to admins for review; shipping/fees and exceptions require admin policy review. No refund is automatic.</p>
                </>}
                <MediaPicker files={caseMedia} onChange={setCaseMedia} onError={onError} onCompressionChange={setCaseMediaCompressing} />
                <footer className="order-case-modal-footer"><button type="button" disabled={saving} onClick={closeForm}>Cancel</button><button type="submit" disabled={saving || caseMediaCompressing}>{caseMediaCompressing ? 'Optimizing photos…' : saving ? 'Submitting…' : activeForm === 'return' ? 'Submit request' : 'Submit complaint'}</button></footer>
            </form>}
            </section>
        </div>}
        {reviews.map((review, index) => <article className="order-case-review" key={`${review.listing_id}-${index}`}>
            <div><strong>{order.items.find((item) => item.listing?.id === review.listing_id)?.listing?.name ?? 'Livestock review'}</strong><span>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)} · {review.status.replaceAll('_', ' ')}</span></div>
            <p>{review.comment || 'No written comment.'}</p><SavedMedia files={review.media} />
        </article>)}
        <div className="order-case-list">{cases.map((item) => <article className="order-case-card" key={item.id}>
            <header><strong>{item.case_type === 'RETURN_REFUND' ? 'Return/refund' : 'Complaint'} · {item.case_reference}</strong><span>{item.status.replaceAll('_', ' ')}{item.escalated_at ? ' · Escalated to admin' : ''}</span></header>
            <p><strong>{item.reason}{item.other_reason ? `: ${item.other_reason}` : ''}</strong> — {item.description}</p>
            {item.requested_amount && <p>Requested livestock amount: PHP {Number(item.requested_amount).toFixed(2)} · Refund: {item.refund_status.replaceAll('_', ' ')}{item.approved_refund_amount ? ` · Approved PHP ${Number(item.approved_refund_amount).toFixed(2)}` : ''}</p>}
            {!!item.requested_items?.length && <ul>{item.requested_items.map((selected) => <li key={`${selected.name}-${selected.quantity}`}>{selected.quantity} × {selected.name} · requested PHP {Number(selected.requested_amount).toFixed(2)}</li>)}</ul>}
            {item.resolution_reason && <p>Resolution: {item.resolution_reason}</p>}
            {item.payout_evidence_url && <PrivateFileViewer url={item.payout_evidence_url} fileName={`farmgate-cod-payout-evidence-${item.case_reference}`} title="COD payout evidence" />}
            <SavedMedia files={item.evidence_media} />
            <ol className="order-case-messages">{item.messages?.map((message) => <li key={message.id}><strong>{message.sender?.name ?? 'Participant'}</strong><time>{new Date(message.created_at).toLocaleString()}</time><p>{message.message}</p><SavedMedia files={message.media_files} /></li>)}</ol>
            {!['RESOLVED', 'REJECTED'].includes(item.status) && <div className="order-case-reply">
                <label>Reply to this case<textarea value={reply[item.id] ?? ''} onChange={(event) => setReply((current) => ({ ...current, [item.id]: event.target.value }))} maxLength={5000} /></label>
                <MediaPicker files={replyMedia[item.id] ?? []} onChange={(files) => setReplyMedia((current) => ({ ...current, [item.id]: files }))} onError={onError} onCompressionChange={(compressing) => setReplyMediaCompressing((current) => ({ ...current, [item.id]: compressing }))} />
                <button type="button" disabled={replyMediaCompressing[item.id]} onClick={() => void sendMessage(item.id)}>{replyMediaCompressing[item.id] ? 'Optimizing photos…' : 'Send reply'}</button>
            </div>}
            <small>Seller response due: {item.seller_response_deadline ? new Date(item.seller_response_deadline).toLocaleString() : 'Not set'}</small>
        </article>)}</div>
        {canSubmit && reviewableItems.length === 0 && !reviews.length && <p className="order-case-policy-note">Every livestock listing in this order already has a review.</p>}
    </section>;
}
