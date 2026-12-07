import React from 'react';
import privacyPolicy from '../../legal/Farmgate Privacy Policy.md?raw';
import termsOfUse from '../../legal/Farmgate Terms of Use.md?raw';

export type FarmgateLegalPage = 'contact' | 'privacy-policy' | 'terms-of-use';

const legalLinks: { href: string; label: string }[] = [
    { href: '#contact', label: 'Contact Us' },
    { href: '#privacy-policy', label: 'Privacy Policy' },
    { href: '#terms-of-use', label: 'Terms of Use' },
];

export function farmgateLegalPageFromHash(hash: string): FarmgateLegalPage | null {
    if (hash === '#contact') return 'contact';
    if (hash === '#privacy-policy') return 'privacy-policy';
    if (hash === '#terms-of-use') return 'terms-of-use';
    return null;
}

function LegalLinksNav({ className, onNavigate }: { className: string; onNavigate?: () => void }) {
    return <nav className={className} aria-label="Support and legal information">
        {legalLinks.map((link) => <a href={link.href} key={link.href} onClick={onNavigate}>{link.label}</a>)}
    </nav>;
}

export function FarmgatePageBottomLegal({ onNavigate }: { onNavigate?: () => void } = {}) {
    return <div className="farmgate-footer-legal">
        <span className="brand-wordmark">FARM<span>GATE</span></span>
        <LegalLinksNav className="farmgate-footer-legal-links" onNavigate={onNavigate} />
    </div>;
}

export function FarmgateHelpLegal({ onNavigate }: { onNavigate?: () => void }) {
    return <section className="farmgate-help-legal" aria-labelledby="farmgate-help-legal-title">
        <div>
            <p className="eyebrow">Support</p>
            <h2 id="farmgate-help-legal-title">Help &amp; Legal</h2>
        </div>
        <LegalLinksNav className="farmgate-help-legal-links" onNavigate={onNavigate} />
    </section>;
}

function renderInline(text: string): React.ReactNode[] {
    const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g);

    return tokens.map((token, index) => {
        if (token.startsWith('**') && token.endsWith('**')) {
            return <strong key={index}>{renderInline(token.slice(2, -2))}</strong>;
        }
        if (token.startsWith('*') && token.endsWith('*')) {
            return <em key={index}>{renderInline(token.slice(1, -1))}</em>;
        }

        const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
        if (!link) return token;

        const [, label, markdownHref] = link;
        const href = label === 'Privacy Policy' && markdownHref === '#'
            ? '#privacy-policy'
            : markdownHref;
        const isExternal = href.startsWith('https://') || href.startsWith('http://');
        if (!isExternal && !href.startsWith('#') && !href.startsWith('mailto:') && !href.startsWith('tel:')) {
            return label;
        }

        return <a key={index} href={href} target={isExternal ? '_blank' : undefined} rel={isExternal ? 'noreferrer' : undefined}>{label}</a>;
    });
}

function renderMarkdown(markdown: string): React.ReactNode[] {
    const blocks: React.ReactNode[] = [];
    let paragraph: string[] = [];
    let listItems: string[] = [];
    let listType: 'ul' | 'ol' | null = null;

    const flushParagraph = () => {
        if (!paragraph.length) return;
        blocks.push(<p key={`paragraph-${blocks.length}`}>{renderInline(paragraph.join(' '))}</p>);
        paragraph = [];
    };

    const flushList = () => {
        if (!listItems.length || !listType) return;
        const List = listType;
        blocks.push(<List key={`list-${blocks.length}`}>{listItems.map((item, index) => <li key={index}>{renderInline(item)}</li>)}</List>);
        listItems = [];
        listType = null;
    };

    for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
        const heading = /^(#{1,6})\s+(.+)$/.exec(line);
        const unordered = /^\s*-\s+(.+)$/.exec(line);
        const ordered = /^\s*\d+\.\s+(.+)$/.exec(line);

        if (heading) {
            flushParagraph();
            flushList();
            const level = Math.min(3, heading[1].length);
            const Heading = `h${level}` as 'h1' | 'h2' | 'h3';
            blocks.push(<Heading key={`heading-${blocks.length}`}>{renderInline(heading[2])}</Heading>);
        } else if (unordered || ordered) {
            flushParagraph();
            const nextType = unordered ? 'ul' : 'ol';
            if (listType && listType !== nextType) flushList();
            listType = nextType;
            listItems.push((unordered ?? ordered)?.[1] ?? '');
        } else if (line.trim() === '---') {
            flushParagraph();
            flushList();
            blocks.push(<hr key={`rule-${blocks.length}`} />);
        } else if (line.trim() === '') {
            flushParagraph();
            flushList();
        } else {
            flushList();
            paragraph.push(line.trim());
        }
    }

    flushParagraph();
    flushList();
    return blocks;
}

function FarmgateLegalCloseButton() {
    return <div className="farmgate-legal-document-actions">
        <button
            type="button"
            className="farmgate-legal-close"
            aria-label="Close legal information and go to login"
            onClick={() => { window.location.hash = '#login'; }}
        >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="m5 5 10 10M15 5 5 15" />
            </svg>
            <span>Close</span>
        </button>
    </div>;
}

export function FarmgateLegalInformation({ page }: { page: FarmgateLegalPage }) {
    if (page === 'contact') {
        return <article className="farmgate-legal-information" aria-labelledby="farmgate-contact-title">
            <FarmgateLegalCloseButton />
            <p className="eyebrow">Farmgate support</p>
            <h1 id="farmgate-contact-title">Contact Us</h1>
            <p>For questions or support, contact Farmgate using one of these official channels.</p>
            <address className="farmgate-contact-details">
                <div><strong>Email</strong><a href="mailto:support@farmgate.site">support@farmgate.site</a></div>
                <div><strong>Alternative email</strong><a href="mailto:farmgatesupport@gmail.com">farmgatesupport@gmail.com</a></div>
                <div><strong>Phone</strong><a href="tel:09537113446">09537113446</a></div>
            </address>
        </article>;
    }

    const content = page === 'privacy-policy'
        ? privacyPolicy
        : termsOfUse.replace('[Privacy Policy](#)', '[Privacy Policy](#privacy-policy)');

    return <article className="farmgate-legal-information farmgate-legal-document">
        <FarmgateLegalCloseButton />
        {renderMarkdown(content)}
    </article>;
}
