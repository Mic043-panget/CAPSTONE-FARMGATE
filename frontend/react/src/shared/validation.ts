export type ValidationMessage = string | null;

export type PasswordRequirements = {
    minimumLength?: number;
    maximumLength?: number;
    requireUppercase?: boolean;
    requireLowercase?: boolean;
    requireNumber?: boolean;
    requireSymbol?: boolean;
};

export type FileValidationOptions = {
    label?: string;
    required?: boolean;
    maximumBytes?: number;
    acceptedTypes?: readonly string[];
};

const philippineMobilePattern = /^(?:09\d{9}|\+639\d{9})$/;
const decimalPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const positiveDecimalPattern = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

export function required(value: string, label: string): ValidationMessage {
    return value.trim() ? null : `${label} is required.`;
}

export function email(value: string): ValidationMessage {
    if (!value.trim()) return 'Email is required.';
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : 'Enter a valid email address.';
}

export function password(value: string, requirements: PasswordRequirements | number = 8): ValidationMessage {
    if (!value) return 'Password is required.';

    const policy = typeof requirements === 'number' ? { minimumLength: requirements } : requirements;
    const minimumLength = Math.max(1, policy.minimumLength ?? 8);

    if (value.length < minimumLength) {
        return `Use at least ${minimumLength} characters.`;
    }

    if (policy.maximumLength !== undefined && value.length > policy.maximumLength) {
        return `Use no more than ${policy.maximumLength} characters.`;
    }

    if (policy.requireUppercase && !/[A-Z]/.test(value)) return 'Include at least one uppercase letter.';
    if (policy.requireLowercase && !/[a-z]/.test(value)) return 'Include at least one lowercase letter.';
    if (policy.requireNumber && !/\d/.test(value)) return 'Include at least one number.';
    if (policy.requireSymbol && !/[^A-Za-z0-9]/.test(value)) return 'Include at least one symbol.';

    return null;
}

export function passwordConfirmation(value: string, originalPassword: string): ValidationMessage {
    if (!value) return 'Confirm your password.';
    return value === originalPassword ? null : 'Passwords do not match.';
}

export function minimumLength(value: string, minimum: number, label: string): ValidationMessage {
    if (!value) return null;
    return value.length >= minimum ? null : `${label} must be at least ${minimum} characters.`;
}

export function maximumLength(value: string, maximum: number, label: string): ValidationMessage {
    return value.length <= maximum ? null : `${label} must be no more than ${maximum} characters.`;
}

export function normalizePhilippineMobileNumber(value: string): string | null {
    const compact = value.trim().replace(/[\s().-]/g, '');
    if (!philippineMobilePattern.test(compact)) return null;
    return compact.startsWith('+63') ? `0${compact.slice(3)}` : compact;
}

export function philippineMobileNumber(value: string): ValidationMessage {
    if (!value.trim()) return 'Phone number is required.';
    return normalizePhilippineMobileNumber(value)
        ? null
        : 'Enter a valid Philippine mobile number (09XXXXXXXXX or +639XXXXXXXXX).';
}

function parseDecimal(value: string, label: string): number | ValidationMessage {
    const normalized = value.trim();
    if (!normalized || !decimalPattern.test(normalized)) {
        return `${label} must be a valid number.`;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : `${label} must be a finite number.`;
}

export function positiveNumber(value: string, label: string): ValidationMessage {
    const normalized = value.trim();
    if (!normalized || !positiveDecimalPattern.test(normalized)) {
        return `${label} must be greater than zero.`;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) && parsed > 0 ? null : `${label} must be greater than zero.`;
}

export function wholeNumber(
    value: string,
    label: string,
    minimum?: number,
    maximum?: number,
): ValidationMessage {
    const normalized = value.trim();
    if (!normalized || !/^[+-]?\d+$/.test(normalized)) {
        return `${label} must be a valid whole number.`;
    }

    const parsed = Number(normalized);
    if (!Number.isSafeInteger(parsed)) return `${label} must be a valid whole number.`;
    if (minimum !== undefined && parsed < minimum) return `${label} must be at least ${minimum}.`;
    if (maximum !== undefined && parsed > maximum) return `${label} must be no more than ${maximum}.`;
    return null;
}

export function decimalNumber(value: string, label: string, allowNegative = false): ValidationMessage {
    const parsed = parseDecimal(value, label);
    if (typeof parsed !== 'number') return parsed;
    if (!allowNegative && parsed < 0) return `${label} cannot be negative.`;
    return null;
}

export function nonNegativeNumber(value: string, label: string): ValidationMessage {
    const parsed = parseDecimal(value, label);
    if (typeof parsed !== 'number') return parsed;
    return parsed >= 0 ? null : `${label} cannot be negative.`;
}

export function numericalRange(value: string, label: string, minimum: number, maximum: number): ValidationMessage {
    const parsed = parseDecimal(value, label);
    if (typeof parsed !== 'number') return parsed;
    if (parsed < minimum || parsed > maximum) {
        return `${label} must be between ${minimum} and ${maximum}.`;
    }
    return null;
}

export function productPrice(value: string, label = 'Price'): ValidationMessage {
    return positiveNumber(value, label);
}

export function stockQuantity(value: string, label = 'Quantity', minimum = 0, maximum?: number): ValidationMessage {
    return wholeNumber(value, label, minimum, maximum);
}

export function livestockAge(value: string, label = 'Age in months'): ValidationMessage {
    return wholeNumber(value, label, 0, 600);
}

export function livestockWeight(value: string, label = 'Weight'): ValidationMessage {
    return positiveNumber(value, label);
}

export function validDate(value: string, label = 'Date'): ValidationMessage {
    if (!value.trim()) return `${label} is required.`;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
        ? null
        : `Enter a valid ${label.toLowerCase()}.`;
}

export function validDateTime(value: string, label = 'Date and time'): ValidationMessage {
    if (!value.trim()) return `${label} is required.`;

    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
    if (!match) return `Enter a valid ${label.toLowerCase()}.`;

    const [, yearText, monthText, dayText, hourText, minuteText] = match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const hour = Number(hourText);
    const minute = Number(minuteText);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
        return `Enter a valid ${label.toLowerCase()}.`;
    }

    const parsed = new Date(0);
    parsed.setFullYear(year, month - 1, day);
    parsed.setHours(hour, minute, 0, 0);
    return parsed.getFullYear() === year
        && parsed.getMonth() === month - 1
        && parsed.getDate() === day
        && parsed.getHours() === hour
        && parsed.getMinutes() === minute
        ? null
        : `Enter a valid ${label.toLowerCase()}.`;
}

export function dateTimeRange(
    start: string,
    end: string,
    startLabel = 'Start date and time',
    endLabel = 'End date and time',
): ValidationMessage {
    const startError = validDateTime(start, startLabel);
    if (startError) return startError;
    const endError = validDateTime(end, endLabel);
    if (endError) return endError;

    return new Date(end).getTime() > new Date(start).getTime()
        ? null
        : `${endLabel} must be after ${startLabel.toLowerCase()}.`;
}

export function dateRange(
    start: string,
    end: string,
    startLabel = 'Start date',
    endLabel = 'End date',
): ValidationMessage {
    const startError = validDate(start, startLabel);
    if (startError) return startError;
    const endError = validDate(end, endLabel);
    if (endError) return endError;

    return end >= start ? null : `${endLabel} cannot be earlier than ${startLabel.toLowerCase()}.`;
}

export function requiredSelection(value: string, label: string): ValidationMessage {
    return value.trim() ? null : `Select ${label.toLowerCase()}.`;
}

export function requiredCheckbox(checked: boolean, label: string): ValidationMessage {
    return checked ? null : `Please confirm ${label.toLowerCase()}.`;
}

export function validUrl(value: string, label = 'URL'): ValidationMessage {
    if (!value.trim()) return `${label} is required.`;

    try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:'
            ? null
            : `Enter a valid ${label.toLowerCase()}.`;
    } catch {
        return `Enter a valid ${label.toLowerCase()}.`;
    }
}

export function verificationCode(value: string, length = 6): ValidationMessage {
    if (!new RegExp(`^\\d{${length}}$`).test(value.trim())) {
        return `Enter the ${length}-digit verification code.`;
    }
    return null;
}

export function fileSize(file: File | null, maximumBytes: number, label = 'File'): ValidationMessage {
    if (!file) return null;
    return file.size <= maximumBytes ? null : `${label} must be no larger than ${formatFileSize(maximumBytes)}.`;
}

export function fileType(file: File | null, acceptedTypes: readonly string[], label = 'File'): ValidationMessage {
    if (!file) return null;
    const allowed = acceptedTypes.map((type) => type.toLowerCase());
    const mimeType = file.type.toLowerCase();
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const accepted = allowed.some((type) => type.startsWith('.')
        ? type.slice(1) === extension
        : type.endsWith('/*')
            ? mimeType.startsWith(type.slice(0, -1))
            : mimeType === type);

    return accepted ? null : `${label} must be a supported file type.`;
}

export function imageUpload(file: File | null, options: FileValidationOptions = {}): ValidationMessage {
    const label = options.label ?? 'Image';
    if (!file) return options.required ? `Please upload ${label.toLowerCase()}.` : null;

    const typeError = fileType(file, options.acceptedTypes ?? ['image/jpeg', 'image/png', 'image/webp'], label);
    if (typeError) return typeError;

    return options.maximumBytes === undefined
        ? null
        : fileSize(file, options.maximumBytes, label);
}

export function conditional<T>(
    value: T,
    shouldValidate: boolean,
    validator: (value: T) => ValidationMessage,
): ValidationMessage {
    return shouldValidate ? validator(value) : null;
}

export function requiredWhen(value: string, label: string, shouldBeRequired: boolean): ValidationMessage {
    return shouldBeRequired ? required(value, label) : null;
}

function formatFileSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
    return `${Math.ceil(bytes / 1024)} KB`;
}
