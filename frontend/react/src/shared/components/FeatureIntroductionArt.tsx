import React from 'react';
import type { FeatureIcon } from '../featureIntroductions';

const iconPaths: Record<FeatureIcon, React.ReactNode> = {
    dashboard: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="5" rx="1.5" /><rect x="13" y="10" width="8" height="11" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /></>,
    marketplace: <><path d="M4 9h16l-1 11H5L4 9Z" /><path d="M3 9 5 4h14l2 5M9 9a3 3 0 0 0 6 0" /></>,
    package: <><path d="m3 7 9-4 9 4-9 5-9-5Z" /><path d="M3 7v10l9 4 9-4V7M12 12v9" /></>,
    clipboard: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4.5V3h6v1.5M8 10h8m-8 4h8m-8 4h5" /></>,
    truck: <><path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z" /><circle cx="7" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></>,
    wallet: <><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3 9h18M16 14h2" /><path d="M6 6V4h12" /></>,
    shield: <><path d="M12 3 20 6v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6l8-3Z" /><path d="m8.5 12 2.2 2.2 4.8-5" /></>,
    store: <><path d="M4 10v10h16V10M3 10l2-6h14l2 6" /><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M9 20v-6h6v6" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.2 1-.9 1.7-1.5-.5a8 8 0 0 1-1.7 1l-.3 1.6h-2l-.4-1.5a8 8 0 0 1-1.9 0l-.7 1.4-1.8-.8.3-1.6a8 8 0 0 1-1.4-1.4l-1.6.3-.7-1.8 1.4-.8a8 8 0 0 1 0-1.9l-1.4-.7.8-1.8 1.6.3a8 8 0 0 1 1.4-1.4l-.3-1.6 1.8-.7.8 1.4a8 8 0 0 1 1.9 0l.7-1.4 1.8.8-.3 1.6a8 8 0 0 1 1.4 1.4l1.6-.3.7 1.8-1.4.8a8 8 0 0 1 0 1.9Z" /></>,
    megaphone: <><path d="m4 10 14-5v14L4 14zM4 10v4m4 1 2 6h4l-2-5" /><path d="M21 9v6" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 6" /></>,
    ticket: <><path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4V6Z" /><path d="M13 7v2m0 3v2m0 3v1" /></>,
    gift: <><path d="M3 10h18v11H3zM2 6h20v4H2zM12 6v15" /><path d="M12 6H8a2 2 0 1 1 2-2c0 1 2 2 2 2Zm0 0h4a2 2 0 1 0-2-2c0 1-2 2-2 2Z" /></>,
    graduation: <><path d="m2 9 10-5 10 5-10 5L2 9Z" /><path d="M6 11v5c3.5 3 8.5 3 12 0v-5m4-2v6" /></>,
    message: <><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" /></>,
    star: <><path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    scan: <><path d="M4 8V4h4m8 0h4v4M4 16v4h4m8 0h4v-4M7 12h10" /><path d="M8 10v4m3-4v4m3-4v4m3-4v4" /></>,
    chart: <><path d="M4 20V11m5 9V5m5 15v-7m5 7V8" /><path d="M2 20h20" /></>,
    warning: <><path d="m12 3 10 18H2L12 3Z" /><path d="M12 9v5m0 3h.01" /></>,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18M8 14h.01m4 0h.01m4 0h.01m-8 3h.01" /></>,
    'credit-card': <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h4" /></>,
    promotion: <><path d="M4 5h7l9 9-6 6-10-10V5Z" /><circle cx="8" cy="9" r="1" /><path d="m14 7 3-3m1 6 3-1" /></>,
};

export function FeatureIntroductionArt({ icon, title }: { icon: FeatureIcon; title: string }) {
    const rawId = React.useId();
    const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '');

    return <div className="farmgate-feature-art" aria-hidden="true">
        <div className="farmgate-feature-art-glow" />
        <svg className="farmgate-feature-art-illustration" viewBox="0 0 280 210" role="presentation">
            <defs>
                <linearGradient id={`feature-card-${id}`} x1="25" y1="27" x2="244" y2="186" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#fff" stopOpacity=".96" />
                    <stop offset="1" stopColor="#dcebd6" stopOpacity=".62" />
                </linearGradient>
                <linearGradient id={`feature-icon-${id}`} x1="89" y1="66" x2="191" y2="162" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#83a576" />
                    <stop offset="1" stopColor="#28573d" />
                </linearGradient>
                <radialGradient id={`feature-glow-${id}`} cx="0" cy="0" r="1" gradientTransform="matrix(92 0 0 66 138 107)" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#fff" stopOpacity=".92" />
                    <stop offset="1" stopColor="#d4e5cb" stopOpacity="0" />
                </radialGradient>
            </defs>
            <ellipse cx="140" cy="107" rx="116" ry="78" fill={`url(#feature-glow-${id})`} />
            <g className="farmgate-feature-art-sway">
                <rect x="42" y="45" width="105" height="111" rx="18" fill="#c6d9bd" fillOpacity=".42" transform="rotate(-9 42 45)" />
                <rect x="144" y="40" width="92" height="113" rx="18" fill="#fff" fillOpacity=".42" stroke="#fff" strokeOpacity=".75" transform="rotate(8 144 40)" />
            </g>
            <g className="farmgate-feature-art-float">
                <rect x="71" y="45" width="138" height="119" rx="23" fill={`url(#feature-card-${id})`} stroke="#fff" strokeWidth="2" />
                <rect x="88" y="59" width="104" height="84" rx="17" fill="#f3f7ef" />
                <circle cx="140" cy="101" r="36" fill={`url(#feature-icon-${id})`} />
                <svg x="117" y="78" width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
                    {iconPaths[icon]}
                </svg>
                <rect x="101" y="150" width="78" height="5" rx="2.5" fill="#83a576" fillOpacity=".62" />
                <circle cx="220" cy="73" r="12" fill="#fff" fillOpacity=".8" />
                <path d="m216.5 73 2.3 2.3 4.7-5" fill="none" stroke="#4f8257" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="57" cy="129" r="8" fill="#e1edd9" />
                <path d="M54 129h6m-3-3v6" stroke="#658a67" strokeWidth="1.4" strokeLinecap="round" />
            </g>
        </svg>
        <span className="sr-only">{title} illustration</span>
    </div>;
}
