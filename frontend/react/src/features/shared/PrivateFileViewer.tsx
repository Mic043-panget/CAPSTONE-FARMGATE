import React from 'react';
import { createPortal } from 'react-dom';
import api from '../../lib/api';
import { useAccessibleDialog } from '../../shared/hooks/useAccessibleDialog';
import { ViewDetailsAction } from '../../shared/components/Button';

type PrivateFileViewerProps = {
    url: string | null | undefined;
    downloadUrl?: string | null;
    fileName: string;
    mimeType?: string | null;
    title: string;
    actionLabel?: string;
    showLabelOnMobile?: boolean;
};

const mimeExtensions: Record<string, string> = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
};

function responseStatus(error: unknown): number | undefined {
    if (typeof error !== 'object' || error === null || !('response' in error)) return undefined;
    const response = error.response;
    return typeof response === 'object' && response !== null && 'status' in response && typeof response.status === 'number'
        ? response.status
        : undefined;
}

function responseMessage(error: unknown): string | undefined {
    return typeof error === 'object' && error !== null && 'userMessage' in error && typeof error.userMessage === 'string'
        ? error.userMessage
        : undefined;
}

function errorText(error: unknown): string {
    switch (responseStatus(error)) {
        case 401:
            return 'Your session has expired. Sign in again to view this file.';
        case 403:
            return 'You do not have permission to view this file.';
        case 404:
            return 'This file is missing or no longer available.';
        default:
            return responseMessage(error) ?? 'The file could not be loaded. Check your connection and try again.';
    }
}

function inferredMimeType(blob: Blob, fallback: string | null | undefined, fileName: string): string {
    if (blob.type) return blob.type.split(';', 1)[0].toLowerCase();
    if (fallback) return fallback.split(';', 1)[0].toLowerCase();
    const extension = fileName.split('.').pop()?.toLowerCase();
    return Object.entries(mimeExtensions).find(([, value]) => value === extension)?.[0] ?? 'application/octet-stream';
}

function safeFilename(fileName: string, mimeType: string): string {
    const extension = mimeExtensions[mimeType];
    const rawName = fileName.split(/[\\/]/).pop() ?? '';
    const originalExtension = rawName.match(/\.([a-z0-9]{1,10})$/i)?.[1]?.toLowerCase();
    const baseName = rawName
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .replace(/[<>:"|?*]/g, '-')
        .replace(/\.[^.]*$/, '')
        .trim()
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 100) || 'farmgate-file';

    return `${baseName}.${extension ?? originalExtension ?? 'bin'}`;
}

function originalUrl(url: string): string {
    const result = new URL(url, window.location.origin);
    result.searchParams.set('original', '1');
    return result.toString();
}

export function PrivateFileViewer({
    url,
    downloadUrl,
    fileName,
    mimeType,
    title,
    actionLabel,
    showLabelOnMobile,
}: PrivateFileViewerProps) {
    const [open, setOpen] = React.useState(false);
    const [fileUrl, setFileUrl] = React.useState('');
    const [contentType, setContentType] = React.useState('');
    const [loading, setLoading] = React.useState(false);
    const [loadError, setLoadError] = React.useState('');
    const [downloadError, setDownloadError] = React.useState('');
    const [downloading, setDownloading] = React.useState(false);
    const [zoom, setZoom] = React.useState(1);
    const dialogTitleId = React.useId();
    const dialogRef = useAccessibleDialog<HTMLElement>(open, () => setOpen(false));

    React.useEffect(() => {
        if (!open) return undefined;
        let active = true;
        let objectUrl = '';
        setFileUrl('');
        setContentType('');
        setLoading(true);
        setLoadError('');
        setDownloadError('');
        setZoom(1);

        if (!url) {
            setLoadError('This file is missing or no longer available.');
            setLoading(false);
            return undefined;
        }

        api.get<Blob>(url, { responseType: 'blob', headers: { Accept: '*/*' } })
            .then((response) => {
                if (!active) return;
                objectUrl = URL.createObjectURL(response.data);
                setFileUrl(objectUrl);
                setContentType(inferredMimeType(response.data, mimeType, fileName));
            })
            .catch((error: unknown) => {
                if (active) setLoadError(errorText(error));
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            setFileUrl('');
        };
    }, [fileName, mimeType, open, url]);

    React.useEffect(() => {
        if (!open) return undefined;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = previousOverflow; };
    }, [open]);

    async function downloadOriginal() {
        if (!url) {
            setDownloadError('This file is missing or no longer available.');
            return;
        }

        setDownloading(true);
        setDownloadError('');
        try {
            const response = await api.get<Blob>(downloadUrl ?? originalUrl(url), {
                responseType: 'blob',
                headers: { Accept: '*/*' },
            });
            const type = inferredMimeType(response.data, mimeType, fileName);
            const objectUrl = URL.createObjectURL(response.data);
            const link = document.createElement('a');
            link.href = objectUrl;
            link.download = safeFilename(fileName, type);
            document.body.append(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        } catch (error: unknown) {
            setDownloadError(errorText(error));
        } finally {
            setDownloading(false);
        }
    }

    const supportedImage = ['image/jpeg', 'image/png', 'image/webp'].includes(contentType);
    const supportedPdf = contentType === 'application/pdf';
    const supportedVideo = ['video/mp4', 'video/quicktime', 'video/webm'].includes(contentType);

    return <>
        <ViewDetailsAction contextLabel={title} actionLabel={actionLabel} showLabelOnMobile={showLabelOnMobile} hasPopup="dialog" onClick={() => setOpen(true)} />
        {open && createPortal(<div className="private-file-viewer-backdrop" role="presentation" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
        }}>
            <section ref={dialogRef} className="private-file-viewer" role="dialog" aria-modal="true" aria-labelledby={dialogTitleId}>
                <header className="private-file-viewer-heading">
                    <h2 id={dialogTitleId}>{title}</h2>
                    <button type="button" className="private-file-viewer-close" aria-label="Close file viewer" onClick={() => setOpen(false)}>×</button>
                </header>
                {loading && <p className="private-file-viewer-state" role="status">Loading private file…</p>}
                {loadError && <p className="private-file-viewer-state" role="alert">{loadError}</p>}
                {!loading && fileUrl && supportedImage && <>
                    <div className="private-file-viewer-controls" aria-label="Image zoom controls">
                        <button type="button" aria-label="Zoom out" onClick={() => setZoom((current) => Math.max(0.5, current - 0.25))} disabled={zoom <= 0.5}>−</button>
                        <span>{Math.round(zoom * 100)}%</span>
                        <button type="button" aria-label="Zoom in" onClick={() => setZoom((current) => Math.min(3, current + 0.25))} disabled={zoom >= 3}>+</button>
                        <button type="button" onClick={() => setZoom(1)}>Fit</button>
                    </div>
                    <div className="private-file-viewer-image-stage">
                        <img src={fileUrl} alt={title} style={{ transform: `scale(${zoom})` }} />
                    </div>
                </>}
                {!loading && fileUrl && supportedPdf && <iframe className="private-file-viewer-pdf" src={fileUrl} title={title} />}
                {!loading && fileUrl && supportedVideo && <video className="private-file-viewer-video" src={fileUrl} controls aria-label={title} />}
                {!loading && fileUrl && !supportedImage && !supportedPdf && !supportedVideo && <p className="private-file-viewer-state" role="status">This file type cannot be previewed here. You can still download the original file.</p>}
                <footer className="private-file-viewer-actions">
                    <button type="button" className="private-file-viewer-download" onClick={() => void downloadOriginal()} disabled={downloading || loading || Boolean(loadError)}>
                        {downloading ? 'Preparing download…' : 'Download original'}
                    </button>
                    <button type="button" className="private-file-viewer-close-action" onClick={() => setOpen(false)}>Close</button>
                    {downloadError && <p role="alert">{downloadError}</p>}
                </footer>
            </section>
        </div>, document.body)}
    </>;
}
