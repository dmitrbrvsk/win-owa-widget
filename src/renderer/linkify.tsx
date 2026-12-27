import { isHttpLink, safeUrl, splitByLinks, urlHost } from '../shared/meeting-url';

/** Turns bare https links in plain text into anchors, without touching anything else. */
export function linkify(text: string, onOpen: (url: string) => void) {
    const parts = splitByLinks(text);
    let offset = 0;
    return parts.map((p) => {
        if (!p) return null;
        const partOffset = offset;
        offset += p.length;
        return isHttpLink(p) ? (
            <a
                key={partOffset}
                href={safeUrl(p) ?? undefined}
                title={urlHost(p)}
                onClick={(ev) => {
                    ev.preventDefault();
                    onOpen(p);
                }}
            >
                {p}
            </a>
        ) : (
            <span key={partOffset}>{p}</span>
        );
    });
}
