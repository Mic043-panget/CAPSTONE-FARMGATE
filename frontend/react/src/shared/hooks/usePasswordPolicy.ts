import React from 'react';
import api from '../../lib/api';

const defaultMinimumLength = 8;

function isValidMinimumLength(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 255;
}

export function usePasswordPolicy() {
    const [minimumLength, setMinimumLength] = React.useState(defaultMinimumLength);
    const [loadError, setLoadError] = React.useState(false);

    React.useEffect(() => {
        let isCurrent = true;

        api.get<{ minimum_password_length?: unknown }>('/api/rider-registration/policy')
            .then(({ data }) => {
                const configuredLength = data.minimum_password_length;
                if (!isValidMinimumLength(configuredLength)) {
                    throw new Error('Password policy response is invalid.');
                }

                if (isCurrent) setMinimumLength(configuredLength);
            })
            .catch(() => {
                if (isCurrent) setLoadError(true);
            });

        return () => {
            isCurrent = false;
        };
    }, []);

    return { minimumLength, loadError };
}
