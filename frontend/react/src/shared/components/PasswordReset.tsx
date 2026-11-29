import React from 'react';
import api, { initializeCsrf } from '../../lib/api';
import { ValidatedField } from './ValidatedField';
import { useFormValidation } from '../hooks/useFormValidation';
import { usePasswordPolicy } from '../hooks/usePasswordPolicy';
import {
    email as validateEmail,
    password as validatePassword,
    passwordConfirmation as validatePasswordConfirmation,
} from '../validation';

type ForgotPasswordFormProps = {
    initialEmail: string;
    onBack: () => void;
};

export function ForgotPasswordForm({ initialEmail, onBack }: ForgotPasswordFormProps) {
    const [email, setEmail] = React.useState(initialEmail);
    const [busy, setBusy] = React.useState(false);
    const [message, setMessage] = React.useState('');
    const [error, setError] = React.useState('');
    const [validationAttempt, setValidationAttempt] = React.useState(0);
    const forgotFormRef = React.useRef<HTMLFormElement>(null);
    const validation = useFormValidation({ email }, { rules: { email: validateEmail }, formRef: forgotFormRef });

    async function submit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setValidationAttempt((attempt) => attempt + 1);
        if (!validation.validateForm().isValid) return;

        setBusy(true);
        setError('');
        setMessage('');
        const submittedValues = { email };
        try {
            await initializeCsrf();
            const response = await api.post<{ message: string }>('/api/auth/forgot-password', { email });
            setMessage(response.data.message);
        } catch (requestError: any) {
            const fallbackMessage = requestError.response?.status === 429
                ? 'Too many requests. Please wait a moment before trying again.'
                : 'We could not send reset instructions right now. Please try again.';
            const appliedErrors = validation.applyBackendErrors(
                requestError.response?.data?.errors,
                submittedValues,
                fallbackMessage,
            );
            setError(appliedErrors.mappedFields.length > 0 ? '' : appliedErrors.formMessage ?? fallbackMessage);
        } finally {
            setBusy(false);
        }
    }

    return <div className="password-reset-form">
        <p>Enter your email and we’ll send a password-reset link if an account matches it.</p>
        <form ref={forgotFormRef} noValidate onSubmit={(event) => void submit(event)}>
            <ValidatedField name="email" serverError={validation.serverErrors.email} validationTrigger={validationAttempt} label="Email address" type="email" autoComplete="email" value={email} onChange={(value) => { validation.markFieldChanged('email'); setEmail(value); setError(''); }} validate={validation.validatorFor('email')} required />
            {error && <p className="error" role="alert">{error}</p>}
            {message && <p className="password-reset-success" role="status">{message}</p>}
            <button type="submit" disabled={busy}>{busy ? 'Sending...' : 'Send reset link'}</button>
        </form>
        <button className="password-reset-back" type="button" onClick={onBack}>Back to log in</button>
    </div>;
}

type PasswordResetPageProps = {
    hash: string;
};

function resetCredentialsFromHash(hash: string): { email: string; token: string } {
    const prefix = '#reset-password?';
    if (!hash.startsWith(prefix)) return { email: '', token: '' };
    const query = new URLSearchParams(hash.slice(prefix.length));

    return { email: query.get('email') ?? '', token: query.get('token') ?? '' };
}

export function PasswordResetPage({ hash }: PasswordResetPageProps) {
    const credentials = React.useMemo(() => resetCredentialsFromHash(hash), [hash]);
    const passwordPolicy = usePasswordPolicy();
    const [password, setPassword] = React.useState('');
    const [confirmation, setConfirmation] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [message, setMessage] = React.useState('');
    const [error, setError] = React.useState('');
    const [completed, setCompleted] = React.useState(false);
    const [validationAttempt, setValidationAttempt] = React.useState(0);
    const resetFormRef = React.useRef<HTMLFormElement>(null);
    const hasCredentials = Boolean(credentials.email && credentials.token);
    const validation = useFormValidation({ password, confirmation }, {
        rules: {
            password: (value) => validatePassword(value, { minimumLength: passwordPolicy.minimumLength }),
            confirmation: (value, values) => validatePasswordConfirmation(value, values.password),
        },
        fieldNameMap: { password_confirmation: 'confirmation' },
        formRef: resetFormRef,
        dependencies: { password: ['confirmation'] },
    });

    async function submit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError('');
        setMessage('');
        setValidationAttempt((attempt) => attempt + 1);
        if (!validation.validateForm().isValid) return;

        setBusy(true);
        const submittedValues = { password, confirmation };
        try {
            await initializeCsrf();
            const response = await api.post<{ message: string }>('/api/auth/reset-password', {
                ...credentials,
                password,
                password_confirmation: confirmation,
            });
            setMessage(response.data.message);
            setPassword('');
            setConfirmation('');
            validation.resetValidation();
            setCompleted(true);
            window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}#marketplace`);
        } catch (requestError: any) {
            const status = requestError.response?.status;
            const fallbackMessage = status === 422
                ? 'This reset link is invalid or has expired. Request a new link to continue.'
                : status === 429
                    ? 'Too many attempts. Please wait a moment and try again.'
                    : 'We could not reset your password right now. Please try again.';
            const appliedErrors = validation.applyBackendErrors(
                requestError.response?.data?.errors,
                submittedValues,
                fallbackMessage,
            );
            setError(appliedErrors.mappedFields.length > 0 ? '' : appliedErrors.formMessage ?? fallbackMessage);
        } finally {
            setBusy(false);
        }
    }

    return <main className="password-reset-page">
        <section className="password-reset-card" aria-labelledby="password-reset-title">
            <p className="eyebrow">FARMGATE account security</p>
            <h1 id="password-reset-title">Reset your password</h1>
            {!hasCredentials
                ? <p className="error" role="alert">This reset link is invalid or incomplete.</p>
                : completed
                    ? <p className="password-reset-success" role="status">{message}</p>
                    : <form ref={resetFormRef} noValidate onSubmit={(event) => void submit(event)}>
                        <p>Choose a new password for {credentials.email}.</p>
                        <ValidatedField name="password" serverError={validation.serverErrors.password} validationTrigger={validationAttempt} label="New password" type="password" autoComplete="new-password" value={password} onChange={(value) => { validation.markFieldChanged('password'); setPassword(value); setError(''); }} validate={validation.validatorFor('password')} minLength={passwordPolicy.minimumLength} required />
                        <ValidatedField name="confirmation" serverError={validation.serverErrors.confirmation} validationTrigger={validationAttempt} label="Confirm new password" type="password" autoComplete="new-password" value={confirmation} onChange={(value) => { validation.markFieldChanged('confirmation'); setConfirmation(value); setError(''); }} validate={validation.validatorFor('confirmation')} minLength={passwordPolicy.minimumLength} required />
                        {passwordPolicy.loadError && <p className="error" role="status">Current password requirements could not be loaded. The server will still validate your password.</p>}
                        {error && <p className="error" role="alert">{error}</p>}
                        <button type="submit" disabled={busy}>{busy ? 'Updating...' : 'Reset password'}</button>
                    </form>}
            {!hasCredentials || (error && !completed)
                ? <button className="password-reset-back" type="button" onClick={() => { window.location.hash = '#forgot-password'; }}>Request a new reset link</button>
                : completed && <a className="password-reset-back" href="/#marketplace">Return to log in</a>}
        </section>
    </main>;
}
