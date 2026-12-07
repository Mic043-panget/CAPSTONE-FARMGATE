import React from 'react';
import type { UserRole } from '../../shared/types';

export type SwitchableRole = Extract<UserRole, 'BUYER' | 'SELLER' | 'RIDER'>;

const roles: { id: SwitchableRole; label: string; workspace: string }[] = [
    { id: 'BUYER', label: 'Buyer', workspace: 'Buyer marketplace' },
    { id: 'SELLER', label: 'Seller', workspace: 'Seller workspace' },
    { id: 'RIDER', label: 'Rider', workspace: 'Rider workspace' },
];

export function AccountSwitcher({
    currentRole,
    onSwitchAccount,
    className = '',
}: {
    currentRole: SwitchableRole;
    onSwitchAccount: (role: SwitchableRole) => Promise<void>;
    className?: string;
}) {
    const [open, setOpen] = React.useState(false);
    const [switching, setSwitching] = React.useState(false);
    const [error, setError] = React.useState('');
    const firstOptionRef = React.useRef<HTMLButtonElement>(null);
    const switchingRef = React.useRef(false);

    React.useEffect(() => {
        if (!open) return undefined;

        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        firstOptionRef.current?.focus({ preventScroll: true });

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape' && !switchingRef.current) {
                event.preventDefault();
                setOpen(false);
            }
        }

        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = previousOverflow;
            if (previousFocus?.isConnected) previousFocus.focus();
        };
    }, [open]);

    async function switchTo(role: SwitchableRole) {
        if (switchingRef.current || role === currentRole) return;

        switchingRef.current = true;
        setSwitching(true);
        setError('');
        try {
            await onSwitchAccount(role);
        } catch {
            setError('We could not switch accounts. Your current session is still active; please try again.');
            switchingRef.current = false;
            setSwitching(false);
        }
    }

    return <>
        <button
            type="button"
            className={className || 'account-switcher-trigger'}
            aria-label="Switch account"
            title="Switch account"
            onClick={() => { setError(''); setOpen(true); }}
        >
            Switch account
        </button>
        {open && <div className="account-switcher-backdrop" role="presentation" onMouseDown={(event) => {
            if (!switching && event.target === event.currentTarget) setOpen(false);
        }}>
            <section className="account-switcher-dialog" role="dialog" aria-modal="true" aria-labelledby="account-switcher-title">
                <button className="account-switcher-close" type="button" aria-label="Close account switcher" disabled={switching} onClick={() => setOpen(false)}>×</button>
                <p className="eyebrow">Farmgate account</p>
                <h2 id="account-switcher-title">Switch account</h2>
                <p className="account-switcher-current">Currently active: <strong>{roles.find((role) => role.id === currentRole)?.workspace}</strong></p>
                <div className="account-switcher-options" aria-label="Available account types">
                    {roles.map((role) => <button
                        key={role.id}
                        ref={role.id === currentRole ? undefined : firstOptionRef}
                        type="button"
                        className={role.id === currentRole ? 'is-current' : ''}
                        aria-current={role.id === currentRole ? 'true' : undefined}
                        disabled={switching || role.id === currentRole}
                        onClick={() => void switchTo(role.id)}
                    >
                        <span>{role.label} account</span>
                        <small>{role.id === currentRole ? 'Currently active' : `Sign in to ${role.workspace.toLowerCase()}`}</small>
                    </button>)}
                </div>
                <p className="account-switcher-note">Each role uses its own account. You’ll be signed out before entering credentials for another account.</p>
                {error && <p className="error" role="alert">{error}</p>}
                {switching && <p className="account-switcher-status" role="status">Signing out securely…</p>}
            </section>
        </div>}
    </>;
}
