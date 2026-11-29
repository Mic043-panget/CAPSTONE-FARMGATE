import React from 'react';
import { createPortal } from 'react-dom';
import { isRunningAsPWA } from '../pwa';

const INTRO_KEY = 'farmgate-intro-played';
let introStartedInThisRuntime = false;

function shouldShowIntro(): boolean {
    if (!isRunningAsPWA()) return false;

    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return false;
    }

    if (introStartedInThisRuntime) return false;

    try {
        return window.sessionStorage.getItem(INTRO_KEY) !== 'true';
    } catch {
        return true;
    }
}

export function AppIntro() {
    const [visible, setVisible] = React.useState(shouldShowIntro);
    const [exiting, setExiting] = React.useState(false);
    const videoRef = React.useRef<HTMLVideoElement>(null);
    const finishIntro = React.useCallback(() => setExiting(true), []);

    React.useLayoutEffect(() => {
        if (!visible) return undefined;

        const appElement = document.getElementById('app');
        const previousInert = appElement?.inert ?? false;
        const previousAriaHidden = appElement ? appElement.getAttribute('aria-hidden') : null;
        const previousOverflow = document.body.style.overflow;

        if (appElement) {
            appElement.inert = true;
            appElement.setAttribute('aria-hidden', 'true');
        }
        document.body.style.overflow = 'hidden';

        return () => {
            if (appElement) {
                appElement.inert = previousInert;
                if (previousAriaHidden === null) {
                    appElement.removeAttribute('aria-hidden');
                } else {
                    appElement.setAttribute('aria-hidden', previousAriaHidden);
                }
            }
            document.body.style.overflow = previousOverflow;
        };
    }, [visible]);

    React.useEffect(() => {
        if (!visible) return undefined;

        introStartedInThisRuntime = true;
        try {
            window.sessionStorage.setItem(INTRO_KEY, 'true');
        } catch {
            // Session storage is best-effort; it must not block startup.
        }

        const timeout = window.setTimeout(finishIntro, 6500);
        const video = videoRef.current;
        if (!video) {
            finishIntro();
        } else {
            void video.play().catch(finishIntro);
        }

        return () => {
            window.clearTimeout(timeout);
            if (video) {
                video.pause();
                video.removeAttribute('src');
                video.load();
            }
        };
    }, [finishIntro, visible]);

    React.useEffect(() => {
        if (!exiting) return undefined;
        const timeout = window.setTimeout(() => setVisible(false), 250);
        return () => window.clearTimeout(timeout);
    }, [exiting]);

    if (!visible) return null;

    return createPortal(
        <div
            className={`farmgate-intro-screen${exiting ? ' is-exiting' : ''}`}
            role="status"
            aria-label="Starting Farmgate"
        >
            <video
                ref={videoRef}
                className="farmgate-intro-video"
                src="/videos/farmgate-intro-video.mp4"
                autoPlay
                muted
                playsInline
                preload="auto"
                controls={false}
                disablePictureInPicture
                disableRemotePlayback
                onEnded={finishIntro}
                onError={finishIntro}
                aria-hidden="true"
            />
        </div>,
        document.body,
    );
}
