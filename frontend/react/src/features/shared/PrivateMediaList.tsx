import React from 'react';
import { PrivateFileViewer } from './PrivateFileViewer';

export type PrivateMediaFile = {
    id: number;
    mime_type: string;
    original_name: string;
    url: string;
};

export function PrivateMediaList({ files, className, showLabelOnMobile = false }: {
    files?: PrivateMediaFile[] | null;
    className?: string;
    showLabelOnMobile?: boolean;
}) {
    if (!files?.length) return null;

    return <div className={`case-saved-media${className ? ` ${className}` : ''}`}>{files.map((file) => (
        <PrivateFileViewer
            key={file.id}
            url={file.url}
            fileName={file.original_name}
            mimeType={file.mime_type}
            title={file.original_name || 'Private evidence'}
            showLabelOnMobile={showLabelOnMobile}
        />
    ))}</div>;
}
