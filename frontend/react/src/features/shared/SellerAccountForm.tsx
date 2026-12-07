import React from 'react';
import axios from 'axios';
import api, { initializeCsrf } from '../../lib/api';
import type { User } from '../../shared/types';
import { ValidatedField } from '../../shared/components/ValidatedField';
import { useFormValidation } from '../../shared/hooks/useFormValidation';
import { usePasswordPolicy } from '../../shared/hooks/usePasswordPolicy';
import {
    email as validateEmail,
    normalizePhilippineMobileNumber,
    password as validatePassword,
    passwordConfirmation,
    philippineMobileNumber,
    required,
    requiredCheckbox,
    requiredSelection,
} from '../../shared/validation';

type SellerAccountFormProps = {
    mode: 'regular' | 'google';
    initialName?: string;
    initialEmail?: string;
    onSuccess: (user: User) => void;
};

type Locality = { code: string; name: string };
type SellerAccountValues = {
    name: string;
    email: string;
    phoneNumber: string;
    municipalityCode: string;
    barangayCode: string;
    streetAddress: string;
    password: string;
    passwordConfirmation: string;
    termsAccepted: boolean;
};

export function SellerAccountForm({
    mode,
    initialName = '',
    initialEmail = '',
    onSuccess,
}: SellerAccountFormProps) {
    const passwordPolicy = usePasswordPolicy();
    const [values, setValues] = React.useState<SellerAccountValues>({
        name: initialName,
        email: initialEmail,
        phoneNumber: '',
        municipalityCode: '',
        barangayCode: '',
        streetAddress: '',
        password: '',
        passwordConfirmation: '',
        termsAccepted: false,
    });
    const [municipalities, setMunicipalities] = React.useState<Locality[]>([]);
    const [barangays, setBarangays] = React.useState<Locality[]>([]);
    const [locationsLoading, setLocationsLoading] = React.useState(true);
    const [locationsError, setLocationsError] = React.useState('');
    const [passwordRequired, setPasswordRequired] = React.useState(mode === 'regular');
    const [submitting, setSubmitting] = React.useState(false);
    const [phoneCode, setPhoneCode] = React.useState('');
    const [phoneToken, setPhoneToken] = React.useState('');
    const [phoneCodeSent, setPhoneCodeSent] = React.useState(false);
    const [phoneMessage, setPhoneMessage] = React.useState('');
    const [phoneError, setPhoneError] = React.useState('');
    const [phoneLoading, setPhoneLoading] = React.useState(false);
    const formRef = React.useRef<HTMLFormElement>(null);
    const submitInFlight = React.useRef(false);
    const validation = useFormValidation(values, {
        formRef,
        rules: {
            name: (value) => required(value, 'Full name'),
            email: (value) => validateEmail(value),
            phoneNumber: (value) => value.trim() ? philippineMobileNumber(value) : null,
            municipalityCode: (value) => requiredSelection(value, 'city or municipality'),
            barangayCode: (value) => requiredSelection(value, 'barangay'),
            streetAddress: () => null,
            password: (value) => passwordRequired
                ? validatePassword(value, { minimumLength: passwordPolicy.minimumLength })
                : null,
            passwordConfirmation: (value, current) => passwordRequired
                ? passwordConfirmation(value, current.password)
                : null,
            termsAccepted: (value) => requiredCheckbox(value, 'the Terms of Use and Privacy Policy'),
        },
        fieldNameMap: {
            phone_number: 'phoneNumber',
            municipality_code: 'municipalityCode',
            barangay_code: 'barangayCode',
            street_address: 'streetAddress',
            password_confirmation: 'passwordConfirmation',
            terms_accepted: 'termsAccepted',
        },
        dependencies: {
            password: ['passwordConfirmation'],
            municipalityCode: ['barangayCode'],
        },
    });

    React.useEffect(() => {
        let active = true;
        const load = async () => {
            setLocationsLoading(true);
            setLocationsError('');
            try {
                const response = await api.get<{ municipalities: Locality[] }>('/api/seller-registration/locations');
                if (active) setMunicipalities(response.data.municipalities);
            } catch (requestError) {
                if (active) setLocationsError(requestError instanceof Error ? requestError.message : 'Address information could not be loaded.');
            } finally {
                if (active) setLocationsLoading(false);
            }
        };
        void load();
        return () => { active = false; };
    }, []);

    React.useEffect(() => {
        let active = true;
        setBarangays([]);
        if (!values.municipalityCode) return () => { active = false; };

        void api.get<{ barangays: Locality[] }>(`/api/seller-registration/locations/${encodeURIComponent(values.municipalityCode)}/barangays`)
            .then((response) => {
                if (active) setBarangays(response.data.barangays);
            })
            .catch((requestError: unknown) => {
                if (active) setLocationsError(requestError instanceof Error ? requestError.message : 'Barangay information could not be loaded.');
            });
        return () => { active = false; };
    }, [values.municipalityCode]);

    React.useEffect(() => {
        if (mode !== 'google') return;
        let active = true;
        void api.get<{ email: string; name: string; password_required: boolean }>('/api/auth/seller/google-completion')
            .then((response) => {
                if (!active) return;
                setPasswordRequired(response.data.password_required);
                setValues((current) => ({
                    ...current,
                    email: response.data.email,
                    name: current.name || response.data.name,
                }));
            })
            .catch((requestError: unknown) => {
                if (active) setLocationsError(requestError instanceof Error ? requestError.message : 'Your Google registration session has expired.');
            });
        return () => { active = false; };
    }, [mode]);

    function update<Key extends keyof SellerAccountValues>(field: Key, value: SellerAccountValues[Key]): void {
        validation.markFieldChanged(field);
        setValues((current) => ({ ...current, [field]: value }));
        if (field === 'phoneNumber') {
            setPhoneCode('');
            setPhoneToken('');
            setPhoneCodeSent(false);
            setPhoneMessage('');
            setPhoneError('');
        }
    }

    async function sendPhoneCode(): Promise<void> {
        if (phoneLoading || !values.phoneNumber.trim()) return;
        const phoneValidation = philippineMobileNumber(values.phoneNumber);
        if (phoneValidation) {
            validation.setFieldError('phoneNumber', phoneValidation);
            return;
        }
        setPhoneLoading(true);
        setPhoneError('');
        setPhoneMessage('');
        try {
            await initializeCsrf();
            const response = await api.post<{ message: string }>('/api/auth/seller-registration/phone/send', {
                phone_number: normalizePhilippineMobileNumber(values.phoneNumber),
            });
            setPhoneCodeSent(true);
            setPhoneMessage(response.data.message);
        } catch (requestError) {
            setPhoneError(requestError instanceof Error ? requestError.message : 'A verification code could not be sent.');
        } finally {
            setPhoneLoading(false);
        }
    }

    async function verifyPhoneCode(): Promise<void> {
        if (phoneLoading || phoneCode.length !== 6) return;
        setPhoneLoading(true);
        setPhoneError('');
        setPhoneMessage('');
        try {
            await initializeCsrf();
            const response = await api.post<{ message: string; phone_verification_token: string }>('/api/auth/seller-registration/phone/verify', {
                phone_number: normalizePhilippineMobileNumber(values.phoneNumber),
                code: phoneCode,
            });
            setPhoneToken(response.data.phone_verification_token);
            setPhoneMessage(response.data.message);
        } catch (requestError) {
            setPhoneError(requestError instanceof Error ? requestError.message : 'That verification code could not be confirmed.');
        } finally {
            setPhoneLoading(false);
        }
    }

    async function submit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        if (submitInFlight.current || submitting) return;
        const result = validation.validateForm();
        if (!result.isValid) return;
        if (values.phoneNumber.trim() && !phoneToken) {
            setPhoneError('Verify your contact number or remove it to continue without one.');
            return;
        }

        submitInFlight.current = true;
        setSubmitting(true);
        const submittedValues = { ...values };
        try {
            await initializeCsrf();
            const endpoint = mode === 'google'
                ? '/api/auth/seller/google-completion'
                : '/api/auth/register';
            const payload = {
                name: values.name.trim(),
                ...(mode === 'regular' ? { email: values.email.trim(), role: 'SELLER' } : {}),
                phone_number: normalizePhilippineMobileNumber(values.phoneNumber) ?? '',
                municipality_code: values.municipalityCode,
                barangay_code: values.barangayCode,
                street_address: values.streetAddress.trim(),
                ...(passwordRequired ? {
                    password: values.password,
                    password_confirmation: values.passwordConfirmation,
                } : {}),
                phone_verification_token: phoneToken || undefined,
                terms_accepted: values.termsAccepted,
            };
            const response = await api.post<{ user: User }>(endpoint, payload);
            onSuccess(response.data.user);
        } catch (requestError: unknown) {
            const response = axios.isAxiosError<{ errors?: unknown; message?: unknown }>(requestError)
                ? requestError.response?.data
                : undefined;
            const fallbackMessage = requestError instanceof Error ? requestError.message : 'Seller registration could not be completed.';
            const applied = validation.applyBackendErrors(response?.errors, submittedValues, fallbackMessage);
            if (!applied.mappedFields.length) {
                validation.setFormError(applied.formMessage ?? fallbackMessage);
            }
        } finally {
            submitInFlight.current = false;
            setSubmitting(false);
        }
    }

    const isGoogle = mode === 'google';

    return <form ref={formRef} className="seller-account-form" noValidate onSubmit={(event) => void submit(event)} aria-busy={submitting}>
        <div className="seller-account-form-heading">
            <h2>{isGoogle ? 'Complete your account' : 'Seller registration'}</h2>
            <p>{isGoogle
                ? `You're signing in with ${values.email || initialEmail}. Just a few more details to finish setting up your Emoorm seller account.`
                : 'Set up your seller account to manage your livestock and orders.'}</p>
        </div>
        <fieldset disabled={submitting}>
            <legend>Personal information</legend>
            {isGoogle && <div className="seller-google-account">
                <span>Google account</span>
                <strong>{values.email || 'Loading verified Google email...'}</strong>
                <small>This verified address is read-only.</small>
            </div>}
            {!isGoogle && <ValidatedField name="email" label="Email address" type="email" autoComplete="email" maxLength={255} value={values.email} onChange={(value) => update('email', value)} validate={validation.validatorFor('email')} serverError={validation.serverErrors.email} leadingIcon={<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>} required />}
            <div className="seller-account-form-grid">
                <ValidatedField name="name" label="Full name" autoComplete="name" maxLength={120} value={values.name} onChange={(value) => update('name', value)} validate={validation.validatorFor('name')} serverError={validation.serverErrors.name} leadingIcon={<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20c.7-3.5 3.2-5.3 7.5-5.3s6.8 1.8 7.5 5.3" /></svg>} required />
                <ValidatedField name="phoneNumber" label="Contact number (optional)" type="tel" autoComplete="tel" maxLength={30} value={values.phoneNumber} onChange={(value) => update('phoneNumber', value)} validate={validation.validatorFor('phoneNumber')} serverError={validation.serverErrors.phoneNumber} leadingIcon={<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 3h10v18H7z" /><path d="M10 6h4M11 18h2" /></svg>} />
            </div>
            {values.phoneNumber.trim() && <div className="seller-phone-verification">
                {!phoneToken && <button type="button" disabled={phoneLoading} onClick={() => void sendPhoneCode()}>
                    {phoneLoading ? 'Please wait...' : phoneCodeSent ? 'Resend verification code' : 'Verify contact number'}
                </button>}
                {phoneCodeSent && !phoneToken && <div className="seller-phone-code-row">
                    <label htmlFor="seller-phone-code">6-digit verification code</label>
                    <input id="seller-phone-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={phoneCode} onChange={(event) => setPhoneCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
                    <button type="button" disabled={phoneLoading || phoneCode.length !== 6} onClick={() => void verifyPhoneCode()}>{phoneLoading ? 'Checking...' : 'Confirm code'}</button>
                </div>}
                {phoneError && <p className="field-error" role="alert">{phoneError}</p>}
                {phoneMessage && <p className={phoneToken ? 'seller-phone-verified' : ''} role="status">{phoneMessage}</p>}
            </div>}
        </fieldset>

        <fieldset disabled={submitting}>
            <legend>Address information</legend>
            <p className="seller-address-note">We currently serve Oriental Mindoro (MIMAROPA) only.</p>
            <ValidatedField label="Province" value="Oriental Mindoro, MIMAROPA" onChange={() => undefined} readOnly />
            {locationsLoading
                ? <p role="status">Loading supported municipalities...</p>
                : locationsError
                    ? <p className="field-error" role="alert">{locationsError}</p>
                    : <div className="seller-account-form-grid">
                        <ValidatedField
                            as="select"
                            name="municipalityCode"
                            label="City / Municipality"
                            value={values.municipalityCode}
                            onChange={(value) => {
                                update('municipalityCode', value);
                                update('barangayCode', '');
                            }}
                            validate={validation.validatorFor('municipalityCode')}
                            serverError={validation.serverErrors.municipalityCode}
                            required
                        >
                            <option value="">Select a city or municipality</option>
                            {municipalities.map((municipality) => <option key={municipality.code} value={municipality.code}>{municipality.name}</option>)}
                        </ValidatedField>
                        <ValidatedField
                            as="select"
                            name="barangayCode"
                            label="Barangay"
                            value={values.barangayCode}
                            onChange={(value) => update('barangayCode', value)}
                            validate={validation.validatorFor('barangayCode')}
                            serverError={validation.serverErrors.barangayCode}
                            disabled={!values.municipalityCode || submitting}
                            required
                        >
                            <option value="">Select a barangay</option>
                            {barangays.map((barangay) => <option key={barangay.code} value={barangay.code}>{barangay.name}</option>)}
                        </ValidatedField>
                    </div>}
            <ValidatedField name="streetAddress" label="Street / House No. (optional)" autoComplete="street-address" maxLength={255} value={values.streetAddress} onChange={(value) => update('streetAddress', value)} serverError={validation.serverErrors.streetAddress} leadingIcon={<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>} />
        </fieldset>

        <fieldset disabled={submitting}>
            <legend>Account security</legend>
            {passwordRequired ? <div className="seller-account-form-grid">
                <ValidatedField name="password" label="Password" type="password" autoComplete="new-password" value={values.password} onChange={(value) => update('password', value)} validate={validation.validatorFor('password')} serverError={validation.serverErrors.password} minLength={passwordPolicy.minimumLength} required />
                <ValidatedField name="passwordConfirmation" label="Confirm password" type="password" autoComplete="new-password" value={values.passwordConfirmation} onChange={(value) => update('passwordConfirmation', value)} validate={validation.validatorFor('passwordConfirmation')} serverError={validation.serverErrors.passwordConfirmation} minLength={passwordPolicy.minimumLength} required />
            </div> : <p className="seller-form-note">You can set or reset a local password later in your account security settings.</p>}
            <label className="seller-terms-checkbox">
                <input
                    name="termsAccepted"
                    type="checkbox"
                    checked={values.termsAccepted}
                    aria-invalid={Boolean(validation.errors.termsAccepted)}
                    aria-describedby={validation.errors.termsAccepted ? 'seller-terms-error' : undefined}
                    onChange={(event) => update('termsAccepted', event.target.checked)}
                />
                <span>I agree to the <a href="/#terms-of-use" target="_blank" rel="noreferrer">Terms of Use</a> and <a href="/#privacy-policy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span>
            </label>
            {validation.errors.termsAccepted && <p className="field-error" id="seller-terms-error" role="status">{validation.errors.termsAccepted}</p>}
        </fieldset>
        {passwordPolicy.loadError && <p className="seller-form-note" role="status">Current password requirements could not be loaded. The server will still validate your password.</p>}
        {(validation.formError || validation.serverErrors.termsAccepted) && <p className="error" role="alert">{validation.formError || validation.serverErrors.termsAccepted}</p>}
        <button className="farmgate-login-submit seller-account-submit" type="submit" disabled={submitting || locationsLoading || Boolean(locationsError)}>
            <span>{submitting ? 'Creating your account...' : isGoogle ? 'Complete seller account' : 'Create seller account'}</span>
            {!submitting && <span aria-hidden="true">↗</span>}
        </button>
    </form>;
}
