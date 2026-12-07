import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'subtle' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg';

type ButtonBaseProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'aria-label'> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
    loading?: boolean;
    leadingIcon?: React.ReactNode;
    trailingIcon?: React.ReactNode;
    className?: string;
};

type ButtonProps = ButtonBaseProps & (
    | { iconOnly: true; 'aria-label': string; children?: never }
    | { iconOnly?: false; 'aria-label'?: string; children: React.ReactNode }
);

export function Button({
    variant = 'secondary',
    size = 'md',
    loading = false,
    leadingIcon,
    trailingIcon,
    iconOnly = false,
    className,
    type = 'button',
    disabled,
    children,
    ...props
}: ButtonProps) {
    const classes = [
        'fg-button',
        `fg-button--${variant}`,
        `fg-button--${size}`,
        iconOnly ? 'fg-button--icon-only' : '',
        loading ? 'is-loading' : '',
        className ?? '',
    ].filter(Boolean).join(' ');

    return <button
        {...props}
        type={type}
        className={classes}
        disabled={disabled || loading}
        aria-busy={loading || props['aria-busy'] || undefined}
    >
        {loading && <span className="fg-button__spinner" aria-hidden="true" />}
        {loading && <span className="sr-only" role="status">Loading</span>}
        {!iconOnly && leadingIcon && <span className="fg-button__icon" aria-hidden="true">{leadingIcon}</span>}
        {!iconOnly && children}
        {!iconOnly && trailingIcon && <span className="fg-button__icon" aria-hidden="true">{trailingIcon}</span>}
        {iconOnly && leadingIcon}
    </button>;
}

type ViewDetailsActionProps = {
    onClick?: React.MouseEventHandler<HTMLButtonElement>;
    contextLabel: string;
    expanded?: boolean;
    controls?: string;
    disabled?: boolean;
    loading?: boolean;
    role?: React.AriaRole;
    hasPopup?: 'dialog' | 'menu';
    asSummary?: boolean;
    disclosure?: boolean;
    iconVariant?: 'default' | 'eye';
    actionLabel?: string;
    showLabelOnMobile?: boolean;
};

export function ViewDetailsAction({
    onClick,
    contextLabel,
    expanded,
    controls,
    disabled,
    loading,
    role,
    hasPopup,
    asSummary,
    disclosure,
    iconVariant = 'default',
    actionLabel = 'View full details',
    showLabelOnMobile = false,
}: ViewDetailsActionProps) {
    const isDisclosure = disclosure ?? expanded !== undefined;
    const label = isDisclosure ? expanded ? 'Hide details' : 'View details' : actionLabel;
    const className = `farmgate-view-details-button${showLabelOnMobile ? ' farmgate-view-details-button--mobile-label' : ''}`;
    const content = <>
        {loading
            ? <span className="farmgate-view-details-spinner" aria-hidden="true" />
            : isDisclosure
            ? iconVariant === 'eye'
                ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z" />
                    <circle cx="12" cy="12" r="2.5" />
                </svg>
                : <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={expanded ? 'is-expanded' : ''}>
                    <path d="m6 9 6 6 6-6" />
                </svg>
            : <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 4h16v16H4zM8 8h8M8 12h8M8 16h5" />
            </svg>}
        <span>{label}</span>
    </>;

    if (asSummary) {
        return <summary className={className} aria-label={`${label} for ${contextLabel}`}>{content}</summary>;
    }

    return <button
        type="button"
        className={className}
        onClick={onClick}
        disabled={disabled || loading}
        aria-label={`${label} for ${contextLabel}`}
        aria-expanded={expanded}
        aria-controls={controls}
        aria-busy={loading || undefined}
        aria-haspopup={hasPopup}
        role={role}
    >{content}</button>;
}
