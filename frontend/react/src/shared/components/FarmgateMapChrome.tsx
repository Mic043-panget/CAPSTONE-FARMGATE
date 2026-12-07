import React from 'react';
import L from 'leaflet';
import { useAccessibleDialog } from '../hooks/useAccessibleDialog';
import './farmgate-expanded-map.css';

type MapInstanceRef = React.RefObject<L.Map | null>;
type SheetState = 'collapsed' | 'half' | 'full';

export function useFarmgateMapFullscreen(mapRef: MapInstanceRef) {
    const [isFullscreen, setIsFullscreen] = React.useState(false);
    const [sheetState, setSheetState] = React.useState<SheetState>('half');
    const historyEntryRef = React.useRef(false);

    const closeFullscreen = React.useCallback(() => {
        setIsFullscreen(false);
        if (historyEntryRef.current) {
            historyEntryRef.current = false;
            window.history.back();
        }
    }, []);

    React.useEffect(() => {
        if (!isFullscreen) return undefined;
        const historyState = typeof window.history.state === 'object' && window.history.state !== null
            ? window.history.state
            : {};
        window.history.pushState({ ...historyState, farmgateExpandedMap: true }, '', window.location.href);
        historyEntryRef.current = true;
        const oldOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        document.documentElement.classList.add('farmgate-expanded-map-open');
        let frame = 0;

        const handlePopState = () => {
            if (!historyEntryRef.current) return;
            historyEntryRef.current = false;
            setIsFullscreen(false);
        };
        const handleResize = () => {
            window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(() => mapRef.current?.invalidateSize({ pan: false }));
        };

        window.addEventListener('popstate', handlePopState);
        window.addEventListener('resize', handleResize);
        handleResize();

        return () => {
            window.cancelAnimationFrame(frame);
            window.removeEventListener('popstate', handlePopState);
            window.removeEventListener('resize', handleResize);
            document.body.style.overflow = oldOverflow;
            document.documentElement.classList.remove('farmgate-expanded-map-open');
            if (historyEntryRef.current) {
                historyEntryRef.current = false;
                window.history.back();
            }
        };
    }, [isFullscreen, mapRef]);

    const toggleFullscreen = React.useCallback(() => {
        if (isFullscreen) {
            closeFullscreen();
            return;
        }
        setSheetState('half');
        setIsFullscreen(true);
    }, [closeFullscreen, isFullscreen]);

    return { isFullscreen, sheetState, setSheetState, toggleFullscreen, closeFullscreen };
}

export function FarmgateMapHeader({ title, subtitle, controlsId, isFullscreen, onToggleFullscreen, sheetState, onSheetStateChange }: {
    title: string;
    subtitle: string;
    controlsId: string;
    isFullscreen: boolean;
    onToggleFullscreen: () => void;
    sheetState: SheetState;
    onSheetStateChange: (state: SheetState) => void;
}) {
    const dragStartY = React.useRef<number | null>(null);

    function handlePointerUp(event: React.PointerEvent<HTMLButtonElement>) {
        if (dragStartY.current === null) return;
        const delta = event.clientY - dragStartY.current;
        dragStartY.current = null;
        if (delta < -28) onSheetStateChange(sheetState === 'collapsed' ? 'half' : 'full');
        else if (delta > 28) onSheetStateChange(sheetState === 'full' ? 'half' : 'collapsed');
    }

    return <header className="farmgate-map-header">
        {isFullscreen && <button type="button" className="farmgate-map-back" onClick={onToggleFullscreen}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6M9 12h12" /></svg>
            <span>Back to page</span>
        </button>}
        {isFullscreen && <button
            type="button"
            className="farmgate-map-sheet-handle"
            aria-label={`Information panel ${sheetState === 'full' ? 'fully expanded' : sheetState === 'half' ? 'half expanded' : 'collapsed'}. Activate to change its size.`}
            aria-controls={`${controlsId}-sidebar`}
            aria-expanded={sheetState !== 'collapsed'}
            onClick={() => onSheetStateChange(sheetState === 'collapsed' ? 'half' : sheetState === 'half' ? 'full' : 'collapsed')}
            onPointerDown={(event) => {
                dragStartY.current = event.clientY;
                event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerUp={handlePointerUp}
        ><span aria-hidden="true" /></button>}
        <span className="farmgate-map-header-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" /><path d="M9 3v15M15 6v15" /></svg>
        </span>
        <div className="farmgate-map-header-copy">
            <h3>{title}</h3>
            <small>{subtitle}</small>
        </div>
        <button
            type="button"
            className="farmgate-map-fullscreen"
            aria-label={isFullscreen ? 'Exit expanded map' : 'Expand map to fullscreen'}
            aria-controls={controlsId}
            aria-pressed={isFullscreen}
            title={isFullscreen ? 'Exit expanded map' : 'Expand map'}
            onClick={onToggleFullscreen}
        >
            {isFullscreen
                ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3v5H3M16 3v5h5M8 21v-5H3M16 21v-5h5" /></svg>
                : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" /></svg>}
        </button>
    </header>;
}

export function FarmgateMapControls({ mapRef, onFit, fitLabel, onLocate, locating = false }: {
    mapRef: MapInstanceRef;
    onFit?: () => void;
    fitLabel?: string;
    onLocate?: () => void;
    locating?: boolean;
}) {
    return <div className="farmgate-expanded-map-controls" aria-label="Map controls">
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => mapRef.current?.zoomIn()}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => mapRef.current?.zoomOut()}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
        </button>
        {onFit && <button type="button" aria-label={fitLabel ?? 'Fit locations in map'} title={fitLabel ?? 'Fit locations'} onClick={onFit}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
        </button>}
        {onLocate && <button type="button" aria-label="Use my current location" title="Use my location" onClick={onLocate} disabled={locating}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
        </button>}
    </div>;
}

export function FarmgateMapWorkspace({ title, subtitle, mapId, mapRef, children, sidebar, onFit, fitLabel, onLocate, locating = false, hasMap = true }: {
    title: string;
    subtitle: string;
    mapId: string;
    mapRef: MapInstanceRef;
    children: React.ReactNode;
    sidebar: React.ReactNode;
    onFit?: () => void;
    fitLabel?: string;
    onLocate?: () => void;
    locating?: boolean;
    hasMap?: boolean;
}) {
    const mapView = useFarmgateMapFullscreen(mapRef);
    const { isFullscreen, sheetState, setSheetState, toggleFullscreen, closeFullscreen } = mapView;
    const dialogRef = useAccessibleDialog<HTMLElement>(isFullscreen, closeFullscreen);

    return <section
        ref={dialogRef}
        className={`farmgate-map-panel farmgate-map-workspace${isFullscreen ? ' is-expanded' : ''}`}
        data-sheet={sheetState}
        role={isFullscreen ? 'dialog' : 'region'}
        aria-modal={isFullscreen ? true : undefined}
        aria-label={isFullscreen ? `${title} expanded map` : title}
        tabIndex={isFullscreen ? -1 : undefined}
    >
        <div className="farmgate-map-canvas-shell" id={mapId}>
            {children}
            {hasMap && <FarmgateMapControls mapRef={mapRef} onFit={onFit} fitLabel={fitLabel} onLocate={onLocate} locating={locating} />}
        </div>
        <aside className="farmgate-map-sidebar" id={`${mapId}-sidebar`} aria-label={`${title} information`}>
            <FarmgateMapHeader
                title={title}
                subtitle={subtitle}
                controlsId={mapId}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                sheetState={sheetState}
                onSheetStateChange={setSheetState}
            />
            <div className="farmgate-map-sidebar-content">{sidebar}</div>
        </aside>
    </section>;
}
