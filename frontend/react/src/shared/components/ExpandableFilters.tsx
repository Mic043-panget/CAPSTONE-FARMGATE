import React from 'react';

type ExpandableFiltersProps = {
    children: React.ReactNode;
    activeFilterCount?: number;
    onReset?: () => void;
    initialExpanded?: boolean;
    id?: string;
    className?: string;
    toolbarContent?: React.ReactNode;
    label?: string;
    hideToggle?: boolean;
};

export function ExpandableFilters({
    children,
    activeFilterCount = 0,
    onReset,
    initialExpanded,
    id,
    className,
    toolbarContent,
    label = 'Filters',
    hideToggle = false,
}: ExpandableFiltersProps) {
    const generatedId = React.useId();
    const panelId = id ?? `expandable-filters-${generatedId.replace(/[^A-Za-z0-9_-]/g, '')}`;
    const [expanded, setExpanded] = React.useState(() => initialExpanded ?? (
        typeof window !== 'undefined' && window.matchMedia('(min-width: 701px)').matches
    ));
    const activeCount = Math.max(0, Math.trunc(activeFilterCount));

    React.useEffect(() => {
        if (initialExpanded !== undefined || typeof window === 'undefined') return;
        const desktopQuery = window.matchMedia('(min-width: 701px)');
        const syncDefaultExpanded = (event: MediaQueryListEvent) => setExpanded(event.matches);
        desktopQuery.addEventListener('change', syncDefaultExpanded);
        return () => desktopQuery.removeEventListener('change', syncDefaultExpanded);
    }, [initialExpanded]);

    return <div className="expandable-filters" data-desktop-expanded={initialExpanded === false ? undefined : 'true'}>
        {(!hideToggle || toolbarContent || (onReset && activeCount > 0)) && <div className="expandable-filters-toolbar">
            {toolbarContent && <div className="expandable-filters-toolbar-content">{toolbarContent}</div>}
            <div className="expandable-filters-actions">
                {!hideToggle && <button
                    type="button"
                    className="admin-event-filter-toggle"
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    onClick={() => setExpanded((current) => !current)}
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M4 5h16l-6.5 7.5v5L10 19v-6.5z"></path>
                    </svg>
                    <span>{label}{activeCount > 0 ? ` (${activeCount})` : ''}</span>
                </button>}
                {onReset && activeCount > 0 && <button className="expandable-filters-reset" type="button" onClick={onReset}>
                    Clear filters
                </button>}
            </div>
        </div>}
        <div
            id={panelId}
            className={`expandable-filters-panel${expanded ? ' is-expanded' : ''}`}
            aria-hidden={!expanded}
            inert={!expanded}
        >
            <div className="expandable-filters-panel-inner">
                <div className={`expandable-filters-content${className ? ` ${className}` : ''}`}>{children}</div>
            </div>
        </div>
    </div>;
}
