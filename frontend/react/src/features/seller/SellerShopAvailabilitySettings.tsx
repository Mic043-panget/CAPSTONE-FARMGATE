import React from 'react';
import api from '../../lib/api';

type OpeningHours = {
    day_of_week: number;
    opening_time: string | null;
    closing_time: string | null;
    is_closed: boolean;
    is_open_24_hours: boolean;
};

type ShopSettings = {
    shop_description: string | null;
    away_return_date: string | null;
    is_away: boolean;
    selling_paused: boolean;
    opening_hours: OpeningHours[];
    timezone: string;
};

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const defaultHours: OpeningHours[] = days.map((_, day_of_week) => ({
    day_of_week,
    opening_time: null,
    closing_time: null,
    is_closed: true,
    is_open_24_hours: false,
}));

function messageFromError(error: unknown, fallback: string): string {
    if (typeof error === 'object' && error !== null && 'userMessage' in error && typeof error.userMessage === 'string') {
        return error.userMessage;
    }

    return fallback;
}

function normalizedHours(hours: OpeningHours[] | undefined): OpeningHours[] {
    return defaultHours.map((defaultDay) => {
        const saved = hours?.find((day) => day.day_of_week === defaultDay.day_of_week);
        return saved ? { ...defaultDay, ...saved } : defaultDay;
    });
}

export function SellerShopAvailabilitySettings() {
    const [settings, setSettings] = React.useState<ShopSettings | null>(null);
    const [description, setDescription] = React.useState('');
    const [awayEnabled, setAwayEnabled] = React.useState(false);
    const [returnDate, setReturnDate] = React.useState('');
    const [sellingPaused, setSellingPaused] = React.useState(false);
    const [openingHours, setOpeningHours] = React.useState(defaultHours);
    const [openingHoursExpanded, setOpeningHoursExpanded] = React.useState(false);
    const [loading, setLoading] = React.useState(true);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState('');
    const [notice, setNotice] = React.useState('');

    React.useEffect(() => {
        let active = true;
        api.get<{ settings: ShopSettings }>('/api/seller/shop-settings')
            .then(({ data }) => {
                if (!active) return;
                setSettings(data.settings);
                setDescription(data.settings.shop_description ?? '');
                setReturnDate(data.settings.away_return_date ?? '');
                setAwayEnabled(Boolean(data.settings.away_return_date));
                setSellingPaused(data.settings.selling_paused);
                setOpeningHours(normalizedHours(data.settings.opening_hours));
            })
            .catch((requestError: unknown) => {
                if (active) setError(messageFromError(requestError, 'Shop availability settings could not be loaded.'));
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => { active = false; };
    }, []);

    function updateDay(index: number, patch: Partial<OpeningHours>) {
        setOpeningHours((current) => current.map((day, dayIndex) => dayIndex === index ? { ...day, ...patch } : day));
    }

    async function save(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setError('');
        setNotice('');

        try {
            const { data } = await api.put<{ settings: ShopSettings }>('/api/seller/shop-settings', {
                shop_description: description.trim() || null,
                away_return_date: awayEnabled ? returnDate || null : null,
                selling_paused: sellingPaused,
                opening_hours: openingHours,
            });
            setSettings(data.settings);
            setReturnDate(data.settings.away_return_date ?? '');
            setAwayEnabled(Boolean(data.settings.away_return_date));
            setNotice('Shop availability settings saved.');
        } catch (requestError: unknown) {
            setError(messageFromError(requestError, 'Shop availability settings could not be saved.'));
        } finally {
            setSaving(false);
        }
    }

    return <section className="seller-shop-settings-card seller-shop-availability" aria-labelledby="seller-availability-title">
        <div>
            <h4 id="seller-availability-title">Shop availability</h4>
            <p>Set your public shop description, operating hours, and whether you can accept new orders.</p>
        </div>
        {loading ? <p className="seller-loading" role="status">Loading shop availability...</p> : <form className="seller-shop-availability-form" onSubmit={(event) => void save(event)}>
            <label>Shop description
                <textarea maxLength={2000} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} />
            </label>

            <div className="seller-availability-toggle">
                <label><input type="checkbox" checked={awayEnabled} onChange={(event) => setAwayEnabled(event.target.checked)} /> Temporarily away</label>
                <p>Your shop and eligible listings stay visible, but buyers cannot place new orders. Existing orders remain available to fulfill.</p>
                {awayEnabled && <label>Return date
                    <input type="date" value={returnDate} onChange={(event) => setReturnDate(event.target.value)} required />
                </label>}
                {settings?.is_away && returnDate && <p role="status">Ordering is paused until {returnDate} (Asia/Manila).</p>}
            </div>

            <div className="seller-availability-toggle">
                <label><input type="checkbox" checked={sellingPaused} onChange={(event) => setSellingPaused(event.target.checked)} /> Stop selling and hide my shop</label>
                <p>Your farm and listings will be hidden from public discovery. Your records stay intact; resuming does not bypass verification or moderation.</p>
            </div>

            <fieldset className="seller-opening-hours">
                <legend>
                    <button
                        className="seller-opening-hours-toggle"
                        type="button"
                        aria-expanded={openingHoursExpanded}
                        aria-controls="seller-opening-hours-content"
                        onClick={() => setOpeningHoursExpanded((expanded) => !expanded)}
                    >
                        Opening hours <span>(Asia/Manila)</span>
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </button>
                </legend>
                <div id="seller-opening-hours-content" className="seller-opening-hours-content" hidden={!openingHoursExpanded}>
                    <p>These hours are displayed to buyers. Away mode controls whether new orders are accepted.</p>
                    {openingHours.map((day, index) => <div className="seller-opening-hours-row" key={day.day_of_week}>
                        <strong>{days[day.day_of_week]}</strong>
                        <label><input type="checkbox" checked={day.is_closed} onChange={(event) => updateDay(index, { is_closed: event.target.checked, is_open_24_hours: false })} /> Closed</label>
                        <label><input type="checkbox" checked={day.is_open_24_hours} disabled={day.is_closed} onChange={(event) => updateDay(index, { is_open_24_hours: event.target.checked })} /> All day</label>
                        <label>Opens
                            <input type="time" value={day.opening_time ?? ''} disabled={day.is_closed || day.is_open_24_hours} onChange={(event) => updateDay(index, { opening_time: event.target.value || null })} />
                        </label>
                        <label>Closes
                            <input type="time" value={day.closing_time ?? ''} disabled={day.is_closed || day.is_open_24_hours} onChange={(event) => updateDay(index, { closing_time: event.target.value || null })} />
                        </label>
                    </div>)}
                </div>
            </fieldset>

            <button className="seller-inline-action" type="submit" disabled={saving}>{saving ? 'Saving availability...' : 'Save shop availability'}</button>
            {error && <p className="seller-shop-settings-error" role="alert">{error}</p>}
            {notice && <p className="seller-notice" role="status">{notice}</p>}
        </form>}
    </section>;
}
