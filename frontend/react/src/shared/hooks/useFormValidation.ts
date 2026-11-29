import React from 'react';

export type FormFieldName<Values extends object> = Extract<keyof Values, string>;
export type FormFieldValidator<Values extends object, Key extends FormFieldName<Values>> =
    (value: Values[Key], values: Values) => string | null;
export type FormValidationRules<Values extends object> = {
    [Key in FormFieldName<Values>]?: FormFieldValidator<Values, Key>;
};

export type ApplyBackendErrorsResult = {
    mappedFields: string[];
    formMessage: string | null;
};

type UseFormValidationOptions<Values extends object> = {
    rules: FormValidationRules<Values>;
    formRef?: React.RefObject<HTMLElement | null>;
    fieldNameMap?: Partial<Record<string, FormFieldName<Values>>>;
    dependencies?: Partial<Record<FormFieldName<Values>, readonly FormFieldName<Values>[]>>;
};

const unsafeMessagePattern = /SQLSTATE|PDOException|Illuminate\\|Symfony\\|stack trace|vendor\/|\/var\/www\/|\.php(?::\d+)?|call to undefined|syntax error|uncaught exception/i;

function isSafeValidationMessage(value: unknown): value is string {
    return typeof value === 'string'
        && value.trim().length > 0
        && value.trim().length <= 500
        && !unsafeMessagePattern.test(value)
        && !/<[^>]*>/.test(value);
}

export function useFormValidation<Values extends object>(
    values: Values,
    { rules, formRef, fieldNameMap = {}, dependencies = {} }: UseFormValidationOptions<Values>,
) {
    const valuesRef = React.useRef(values);
    valuesRef.current = values;
    const rulesRef = React.useRef(rules);
    rulesRef.current = rules;
    const fieldNameMapRef = React.useRef(fieldNameMap);
    fieldNameMapRef.current = fieldNameMap;
    const dependenciesRef = React.useRef(dependencies);
    dependenciesRef.current = dependencies;

    const [touched, setTouched] = React.useState<Partial<Record<FormFieldName<Values>, boolean>>>({});
    const [dirty, setDirty] = React.useState<Partial<Record<FormFieldName<Values>, boolean>>>({});
    const [serverErrors, setServerErrors] = React.useState<Partial<Record<FormFieldName<Values>, string>>>({});
    const [formError, setFormError] = React.useState('');
    const [submissionAttempts, setSubmissionAttempts] = React.useState(0);

    function runValidator<Key extends FormFieldName<Values>>(
        field: Key,
        fieldValue: Values[Key] = valuesRef.current[field],
    ): string | null {
        const validator = rulesRef.current[field] as FormFieldValidator<Values, Key> | undefined;
        if (!validator) return null;

        const currentValues = valuesRef.current;
        const valuesWithField = { ...currentValues, [field]: fieldValue } as Values;
        return validator(fieldValue, valuesWithField);
    }

    function getFieldError<Key extends FormFieldName<Values>>(field: Key): string | null {
        const serverError = serverErrors[field];
        if (serverError) return serverError;
        return touched[field] || submissionAttempts > 0 ? runValidator(field) : null;
    }

    function validatorFor<Key extends FormFieldName<Values>>(field: Key): (value: Values[Key]) => string | null {
        return (value) => runValidator(field, value);
    }

    function setFieldTouched<Key extends FormFieldName<Values>>(field: Key, isTouched = true): void {
        setTouched((current) => ({ ...current, [field]: isTouched }));
    }

    function setFieldError<Key extends FormFieldName<Values>>(field: Key, message: string): void {
        setServerErrors((current) => ({ ...current, [field]: message }));
        setFieldTouched(field);
    }

    function clearFieldError<Key extends FormFieldName<Values>>(field: Key): void {
        const fieldsToClear = new Set<FormFieldName<Values>>([
            field,
            ...(dependenciesRef.current[field] ?? []),
        ]);
        setServerErrors((current) => {
            const next = { ...current };
            for (const dependentField of fieldsToClear) delete next[dependentField];
            return next;
        });
        setFormError('');
    }

    function markFieldChanged<Key extends FormFieldName<Values>>(field: Key): void {
        setTouched((current) => ({ ...current, [field]: true }));
        setDirty((current) => ({ ...current, [field]: true }));
        clearFieldError(field);
    }

    function focusFirstInvalid(field: string): void {
        const form = formRef?.current;
        const controls = form
            ? form.querySelectorAll<HTMLElement>('[name], [data-validation-name]')
            : document.querySelectorAll<HTMLElement>('[name], [data-validation-name]');
        const control = Array.from(controls).find((candidate) =>
            candidate.getAttribute('name') === field || candidate.getAttribute('data-validation-name') === field,
        );

        if (!control) return;
        control.focus();
        control.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function validateForm(): { isValid: boolean; errors: Record<string, string> } {
        const currentValues = valuesRef.current;
        const fieldNames = Object.keys(currentValues) as FormFieldName<Values>[];
        const nextTouched = Object.fromEntries(fieldNames.map((field) => [field, true])) as Partial<Record<FormFieldName<Values>, boolean>>;
        const errors: Record<string, string> = {};

        for (const field of fieldNames) {
            const error = serverErrors[field] ?? runValidator(field);
            if (error) errors[field] = error;
        }

        setTouched(nextTouched);
        setSubmissionAttempts((attempts) => attempts + 1);
        setFormError('');

        const formControls = formRef?.current?.querySelectorAll<HTMLElement>('[name], [data-validation-name]');
        const firstInvalidField = formControls
            ? Array.from(formControls)
                .map((control) => control.getAttribute('name') || control.getAttribute('data-validation-name'))
                .find((field): field is string => Boolean(field && errors[field]))
            : undefined;
        const firstInvalid = firstInvalidField ?? Object.keys(errors)[0];
        if (firstInvalid) {
            window.requestAnimationFrame(() => focusFirstInvalid(firstInvalid));
        }

        return { isValid: Object.keys(errors).length === 0, errors };
    }

    function applyBackendErrors(
        responseErrors: unknown,
        submittedValues?: Partial<Values>,
        fallbackMessage?: unknown,
    ): ApplyBackendErrorsResult {
        const mapped: Partial<Record<FormFieldName<Values>, string>> = {};
        const unmappedMessages: string[] = [];
        let hasStaleMappedError = false;
        const currentValues = valuesRef.current;

        if (typeof responseErrors === 'object' && responseErrors !== null && !Array.isArray(responseErrors)) {
            for (const [backendField, rawMessages] of Object.entries(responseErrors as Record<string, unknown>)) {
                const messages = (Array.isArray(rawMessages) ? rawMessages : [rawMessages])
                    .filter(isSafeValidationMessage)
                    .map((message) => message.trim());
                if (messages.length === 0) continue;

                const rootField = backendField.split('.')[0];
                const normalizedField = backendField.replace(/\.\d+(?=\.|$)/g, '');
                const candidates = [
                    fieldNameMapRef.current[backendField],
                    fieldNameMapRef.current[normalizedField],
                    backendField,
                    normalizedField,
                    rootField,
                ];
                const field = candidates.find((candidate): candidate is FormFieldName<Values> =>
                    typeof candidate === 'string'
                    && candidate.length > 0
                    && Object.prototype.hasOwnProperty.call(currentValues, candidate),
                );

                if (!field) {
                    unmappedMessages.push(...messages);
                    continue;
                }

                if (submittedValues
                    && Object.prototype.hasOwnProperty.call(submittedValues, field)
                    && !Object.is(currentValues[field], submittedValues[field])) {
                    hasStaleMappedError = true;
                    continue;
                }

                mapped[field] = messages[0];
            }
        }

        const safeFallback = isSafeValidationMessage(fallbackMessage) ? fallbackMessage.trim() : null;
        const nextFormMessage = unmappedMessages[0]
            ?? (Object.keys(mapped).length === 0 && !hasStaleMappedError ? safeFallback : null);
        setServerErrors((current) => ({ ...current, ...mapped }));
        setFormError(nextFormMessage ?? '');
        setTouched((current) => ({
            ...current,
            ...Object.fromEntries(Object.keys(mapped).map((field) => [field, true])),
        }));

        return { mappedFields: Object.keys(mapped), formMessage: nextFormMessage };
    }

    function resetValidation(): void {
        setTouched({});
        setDirty({});
        setServerErrors({});
        setFormError('');
        setSubmissionAttempts(0);
    }

    const fieldNames = Object.keys(values) as FormFieldName<Values>[];
    const isValid = fieldNames.every((field) => !serverErrors[field] && !runValidator(field));
    const errors: Partial<Record<FormFieldName<Values>, string>> = {};
    for (const field of fieldNames) {
        const error = getFieldError(field);
        if (error) errors[field] = error;
    }

    return {
        touched,
        dirty,
        errors,
        serverErrors,
        formError,
        submissionAttempts,
        isValid,
        getFieldError,
        validatorFor,
        setFieldTouched,
        setFieldError,
        markFieldChanged,
        clearFieldError,
        validateForm,
        applyBackendErrors,
        resetValidation,
        setFormError,
    };
}
