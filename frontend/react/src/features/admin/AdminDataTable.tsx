import React from 'react';
import api from '../../lib/api';
import { Pagination } from '../../shared/components/Pagination';
import { LoadingSkeleton } from '../../shared/components/LoadingSkeleton';
import { ExpandableFilters } from '../../shared/components/ExpandableFilters';
import { useDebouncedValue } from '../../shared/hooks/useDebouncedValue';
import { showSuccess } from '../../lib/alerts';

type Column = { label: string; className?: string; render: (row: Record<string, any>, refresh: () => void) => React.ReactNode };
type FilterTab = { label: string; value: string };
type SortOption = { label: string; value: string };
type CreateAction = { label: string; endpoint: string; fieldLabel: string; successMessage: string };
type AdminDataTableProps = { title: string; eyebrow: string; endpoint: string; collection: string; columns: Column[]; onError: (message: string) => void; controls?: React.ReactNode; createAction?: CreateAction; filterParam?: string; filterLabel?: string; filterTabs?: FilterTab[]; verifiedParam?: string; sortOptions?: SortOption[]; countTabs?: boolean; searchPlaceholder?: string; initialSearch?: string; onInitialSearchApplied?: () => void; responsiveCards?: boolean; showRecordRange?: boolean; description?: string; presentation?: 'users' | 'orders' | 'deliveries' };

const pageSize = 15;

export function AdminDataTable({ title, eyebrow, endpoint, collection, columns, onError, controls, createAction, filterParam, filterLabel = 'role', filterTabs, verifiedParam, sortOptions, countTabs = false, searchPlaceholder, initialSearch, onInitialSearchApplied, responsiveCards = false, showRecordRange = false, description, presentation }: AdminDataTableProps) {
    const [rows, setRows] = React.useState<Record<string, any>[]>([]);
    const [total, setTotal] = React.useState(0);
    const [statusCounts, setStatusCounts] = React.useState<Record<string, number>>({});
    const [loading, setLoading] = React.useState(true);
    const [loadError, setLoadError] = React.useState('');
    const [page, setPage] = React.useState(1);
    const [search, setSearch] = React.useState('');
    const [filter, setFilter] = React.useState('');
    const [sort, setSort] = React.useState(sortOptions?.[0]?.value ?? '');
    const [verifiedOnly, setVerifiedOnly] = React.useState(false);
    const [revision, setRevision] = React.useState(0);
    const [createOpen, setCreateOpen] = React.useState(false);
    const [createValue, setCreateValue] = React.useState('');
    const [createSaving, setCreateSaving] = React.useState(false);
    const debouncedSearch = useDebouncedValue(search);

    async function submitCreate(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!createAction) return;
        const name = createValue.trim();
        if (!name) {
            onError(`${createAction.fieldLabel} is required.`);
            return;
        }

        setCreateSaving(true);
        try {
            await api.post(`/api/${createAction.endpoint}`, { name });
            showSuccess(createAction.successMessage);
            setCreateOpen(false);
            setCreateValue('');
            setPage(1);
            setRevision((value) => value + 1);
        } catch (requestError: any) {
            onError(requestError.userMessage ?? requestError.response?.data?.message ?? `${createAction.fieldLabel} could not be added.`);
        } finally {
            setCreateSaving(false);
        }
    }

    React.useEffect(() => {
        if (!initialSearch) return;
        setSearch(initialSearch);
        setPage(1);
        onInitialSearchApplied?.();
    }, [initialSearch, onInitialSearchApplied]);

    React.useEffect(() => {
        if (search !== debouncedSearch) return undefined;
        let active = true;
        setLoading(true);
        setLoadError('');
        api.get<Record<string, any>>(`/api/${endpoint}`, { params: { page, search: debouncedSearch || undefined, per_page: pageSize, ...(filterParam ? { [filterParam]: filter || undefined } : {}), ...(sortOptions ? { sort } : {}), ...(verifiedParam && verifiedOnly ? { [verifiedParam]: 1 } : {}) } }).then((response) => {
            if (!active) return;
            const page = response.data[collection];
            setRows(page.data ?? page);
            setTotal(page.total ?? page.length);
            setPage(page.current_page ?? 1);
            if (countTabs) setStatusCounts(response.data.status_counts ?? {});
        }).catch((requestError: any) => { if (active) { const message = requestError.userMessage ?? `The ${title.toLowerCase()} could not be loaded.`; setLoadError(message); onError(message); } }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [endpoint, collection, onError, title, page, search, debouncedSearch, filterParam, filter, sort, sortOptions, verifiedParam, verifiedOnly, revision, countTabs]);

    const firstRecord = total === 0 ? 0 : (page - 1) * pageSize + 1;
    const lastRecord = Math.min(page * pageSize, total);
    const panelClass = presentation === 'users' ? ' admin-users-panel' : presentation === 'orders' ? ' admin-orders-panel' : presentation === 'deliveries' ? ' admin-orders-panel admin-deliveries-panel' : '';
    const showFiltersInline = presentation === 'orders' || presentation === 'deliveries';
    const showFilterTabsDirectly = presentation === 'users';

    return <>
    <section className={`admin-section admin-data-table${panelClass}`}>
        <div className="admin-section-heading">
            <div className="admin-data-table-title">
                <p className="eyebrow">{eyebrow}</p>
                <h2>{title}</h2>
                {description && <p className="admin-data-table-description">{description}</p>}
            </div>
            <div className={`admin-filter${verifiedParam ? ' admin-filter-with-switch' : ''}`}>
                <span className="admin-record-count">{total} records</span>
                {controls}
                {createAction && <button className="seller-inline-action admin-create-icon-button" type="button" aria-label={createAction.label} title={createAction.label} onClick={() => setCreateOpen(true)}><span aria-hidden="true">+</span></button>}
            </div>
        </div>
        {(filterParam && filterTabs || verifiedParam || sortOptions) && <ExpandableFilters
            className="admin-data-filter-controls"
            activeFilterCount={Number(Boolean(filter)) + Number(verifiedOnly)}
            initialExpanded={showFiltersInline || showFilterTabsDirectly ? true : undefined}
            hideToggle={showFiltersInline || showFilterTabsDirectly}
        >
            {filterParam && filterTabs && <div className="admin-data-tabs" role="group" aria-label={`Filter ${title} by ${filterLabel}`}>{filterTabs.map((tab) => <button key={tab.value || 'all'} type="button" aria-pressed={filter === tab.value} className={filter === tab.value ? 'active' : ''} onClick={() => { setFilter(tab.value); setPage(1); }}>{tab.label}{countTabs && <span className="admin-tab-count">{statusCounts[tab.value || 'all'] ?? (tab.value === '' ? total : 0)}</span>}</button>)}</div>}
            {sortOptions && !showFiltersInline && <label className="admin-sort-control">Sort by<select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }}>{sortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>}
            {verifiedParam && <label className="admin-verified-switch"><span>Verified accounts only</span><input type="checkbox" role="switch" checked={verifiedOnly} onChange={(event) => { setVerifiedOnly(event.target.checked); setPage(1); }} /><span className="admin-verified-switch-track" aria-hidden="true" /></label>}
        </ExpandableFilters>}
        <div className="list-tools">
            <label className={`control-search${presentation === 'orders' || presentation === 'deliveries' ? ' admin-orders-search' : ''}`}>
                <span className="sr-only">Search {title}</span>
                {(presentation === 'orders' || presentation === 'deliveries') && <svg className="admin-orders-search-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none"><circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" strokeWidth="1.8" /><path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>}
                <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={searchPlaceholder ?? `Search ${title.toLowerCase()}`} />
            </label>
        </div>
        {loading ? <LoadingSkeleton variant="table" count={5} columns={columns.length} label={`Loading ${title.toLowerCase()}`} />
            : loadError ? <p className="admin-empty" role="alert">{loadError} <button type="button" onClick={() => setRevision((value) => value + 1)}>Try again</button></p>
                : <>
                    {rows.length ? <div className={`data-table-wrap${responsiveCards ? ' admin-responsive-table' : ''}`} role={responsiveCards ? 'region' : undefined} aria-label={responsiveCards ? `${title} results` : undefined} tabIndex={responsiveCards ? 0 : undefined}>
                        <table>
                            <thead><tr>{columns.map((column) => <th key={column.label}>{column.label}</th>)}</tr></thead>
                            <tbody>{rows.map((row, index) => <tr className={presentation === 'users' ? 'admin-user-account-row' : presentation === 'orders' ? 'admin-order-row' : presentation === 'deliveries' ? 'admin-delivery-row' : undefined} key={presentation === 'orders' ? String(row.order_reference ?? index) : presentation === 'deliveries' ? String(row.delivery_reference ?? index) : row.id ?? index}>
                                {columns.map((column) => <td className={column.className} key={column.label} data-label={responsiveCards ? column.label : undefined}>{column.render(row, () => setRevision((value) => value + 1))}</td>)}
                            </tr>)}</tbody>
                        </table>
                    </div> : <p className="admin-empty">No {title.toLowerCase()} found.</p>}
                    {showRecordRange && <p className="admin-record-range" aria-live="polite">Showing {firstRecord}–{lastRecord} of {total} records</p>}
                    <Pagination page={page} lastPage={Math.ceil(total / pageSize)} onChange={setPage} />
                </>}
    </section>
    {createOpen && createAction && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !createSaving) setCreateOpen(false); }}>
        <section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="admin-create-category-heading">
            <h2 id="admin-create-category-heading">{createAction.label}</h2>
            <form onSubmit={(event) => void submitCreate(event)}>
                <label>{createAction.fieldLabel}<input autoFocus type="text" maxLength={120} required value={createValue} onChange={(event) => setCreateValue(event.target.value)} placeholder={`Enter ${createAction.fieldLabel.toLowerCase()}`} /></label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', justifyContent: 'flex-end' }}>
                    <button className="fg-button fg-button--secondary" type="button" disabled={createSaving} onClick={() => { setCreateOpen(false); setCreateValue(''); }}>Cancel</button>
                    <button className="seller-inline-action" type="submit" disabled={createSaving || !createValue.trim()}>{createSaving ? 'Adding...' : createAction.label}</button>
                </div>
            </form>
        </section>
    </div>}
    </>;
}
