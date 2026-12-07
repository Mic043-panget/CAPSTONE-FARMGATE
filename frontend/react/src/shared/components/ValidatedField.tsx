import React from 'react';

type ValidatedControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export type ValidatedFieldProps = {
    label: string;
    value: string;
    onChange: (value: string) => void;
    validate?: (value: string) => string | null;
    name?: string;
    id?: string;
    serverError?: string | null;
    type?: string;
    placeholder?: string;
    required?: boolean;
    minLength?: number;
    maxLength?: number;
    validationTrigger?: number;
    disabled?: boolean;
    readOnly?: boolean;
    autoComplete?: string;
    inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
    min?: React.InputHTMLAttributes<HTMLInputElement>['min'];
    max?: React.InputHTMLAttributes<HTMLInputElement>['max'];
    step?: React.InputHTMLAttributes<HTMLInputElement>['step'];
    className?: string;
    leadingIcon?: React.ReactNode;
    'aria-describedby'?: string;
    inputRef?: React.Ref<ValidatedControl>;
    onBlur?: React.FocusEventHandler<ValidatedControl>;
    children?: React.ReactNode;
    as?: 'input' | 'textarea' | 'select';
};

export function ValidatedField({
    label,
    value,
    onChange,
    validate,
    name,
    id,
    serverError,
    type = 'text',
    placeholder,
    required,
    minLength,
    maxLength,
    validationTrigger = 0,
    disabled,
    readOnly,
    autoComplete,
    inputMode,
    min,
    max,
    step,
    className,
    leadingIcon,
    'aria-describedby': additionalDescribedBy,
    inputRef,
    onBlur,
    children,
    as = 'input',
}: ValidatedFieldProps) {
    const [touched, setTouched] = React.useState(false);
    const [passwordVisible, setPasswordVisible] = React.useState(false);
    const [serverErrorDismissed, setServerErrorDismissed] = React.useState(false);
    const generatedId = React.useId();
    const controlId = id ?? `validated-field-${generatedId}`;
    const errorId = `${controlId}-error`;
    const validationError = validate?.(value) ?? null;
    const error = serverErrorDismissed ? validationError : serverError ?? validationError;
    const showError = Boolean(error && (touched || validationTrigger > 0 || (serverError && !serverErrorDismissed)));
    const describedBy = [additionalDescribedBy, showError ? errorId : null].filter(Boolean).join(' ') || undefined;
    const inputClassName = [className, showError ? 'validated-field-invalid' : null].filter(Boolean).join(' ') || undefined;

    React.useEffect(() => {
        setServerErrorDismissed(false);
    }, [serverError, validationTrigger]);

    const assignInputRef = React.useCallback((element: ValidatedControl | null) => {
        if (typeof inputRef === 'function') {
            inputRef(element);
        } else if (inputRef) {
            inputRef.current = element;
        }
    }, [inputRef]);

    const commonProps = {
        id: controlId,
        name,
        value,
        disabled,
        required,
        className: inputClassName,
        'aria-invalid': showError,
        'aria-describedby': describedBy,
        onChange: (event: React.ChangeEvent<ValidatedControl>) => {
            setTouched(true);
            setServerErrorDismissed(true);
            onChange(event.currentTarget.value);
        },
        onBlur: (event: React.FocusEvent<ValidatedControl>) => {
            setTouched(true);
            onBlur?.(event);
        },
    };

    const errorMessage = showError && error
        ? <span className="field-error" id={errorId} role="status" aria-live="polite">{error}</span>
        : null;

    if (as === 'input' && type === 'password') {
        return <div className="validated-password-field">
            <label htmlFor={controlId}>{label}</label>
            <div className="validated-password-control">
                {leadingIcon && <span className="validated-field-leading-icon" aria-hidden="true">{leadingIcon}</span>}
                <input
                    {...commonProps}
                    ref={assignInputRef}
                    type={passwordVisible ? 'text' : 'password'}
                    autoComplete={autoComplete}
                    inputMode={inputMode}
                    minLength={minLength}
                    maxLength={maxLength}
                    min={min}
                    max={max}
                    step={step}
                    readOnly={readOnly}
                    placeholder={placeholder}
                />
                <button
                    className="validated-password-toggle"
                    type="button"
                    aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                    aria-controls={controlId}
                    aria-pressed={passwordVisible}
                    onClick={() => setPasswordVisible((visible) => !visible)}
                >
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        {passwordVisible
                            ? <><path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c5.5 0 9 7 9 7a15.7 15.7 0 0 1-3.1 3.8M6.2 6.2C3.9 7.7 3 12 3 12s3.5 7 9 7a10.5 10.5 0 0 0 4-.8" /></>
                            : <><path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z" /><circle cx="12" cy="12" r="3" /></>}
                    </svg>
                </button>
            </div>
            {errorMessage}
        </div>;
    }

    if (as === 'textarea') {
        return <label htmlFor={controlId}>
            {label}
            <textarea
                {...commonProps}
                ref={assignInputRef}
                placeholder={placeholder}
                autoComplete={autoComplete}
                inputMode={inputMode}
                minLength={minLength}
                maxLength={maxLength}
                readOnly={readOnly}
            />
            {errorMessage}
        </label>;
    }

    if (as === 'select') {
        return <label htmlFor={controlId}>
            {label}
            <select {...commonProps} ref={assignInputRef}>
                {children}
            </select>
            {errorMessage}
        </label>;
    }

    const input = <input
            {...commonProps}
            ref={assignInputRef}
            type={type}
            placeholder={placeholder}
            autoComplete={autoComplete}
            inputMode={inputMode}
            minLength={minLength}
            maxLength={maxLength}
            min={min}
            max={max}
            step={step}
            readOnly={readOnly}
        />;

    return <label htmlFor={controlId}>
        {label}
        {leadingIcon
            ? <span className="validated-field-control">
                <span className="validated-field-leading-icon" aria-hidden="true">{leadingIcon}</span>
                {input}
            </span>
            : input}
        {errorMessage}
    </label>;
}
