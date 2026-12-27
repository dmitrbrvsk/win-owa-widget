// Plain text from an HTML message body. Decode only bounded entity names and numeric references.
import { isHttpLink, linksInText, safeUrl } from './meeting-url';

const ENTITIES: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    mdash: '—',
    ndash: '–',
    hellip: '…',
};

function decodeEntities(text: string): string {
    return text.replaceAll(
        /&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{1,12});/gi,
        (whole: string, entity: string) => {
            const key = entity.toLowerCase();
            if (!key.startsWith('#')) return Object.hasOwn(ENTITIES, key) ? ENTITIES[key] : whole;
            const hex = key.startsWith('#x');
            const code = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
            if (code < 1 || code > 0x10_ff_ff || (code >= 0xd8_00 && code <= 0xdf_ff)) return ' ';
            return String.fromCodePoint(code);
        },
    );
}

const BLOCK = new Set([
    'p',
    'div',
    'br',
    'tr',
    'li',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'blockquote',
    'pre',
]);

export function tagEnd(html: string, start: number) {
    let quote = '';
    for (let i = start + 1; i < html.length; i++) {
        const c = html[i];
        if (quote) {
            if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '>') return i;
    }
    return -1;
}

/** What a tag leaves in the text: a line break, or a tab that keeps the cells of a row together. */
function separator(name: string, tag: string) {
    if (BLOCK.has(name)) return '\n';
    return tag === '/td' || tag === '/th' ? '\t' : '';
}

/** The web address of an opening `<a>` tag, or nothing for other kinds of links. */
function webAddress(tag: string) {
    const href = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const raw = decodeEntities(href?.[1] ?? href?.[2] ?? href?.[3] ?? '').trim();
    return isHttpLink(raw.toLowerCase()) ? safeUrl(raw) : null;
}

/** What to write for the text of a link, so that where it leads is not lost. */
function linkText(href: string, label: string) {
    const shown = label.trim();
    // A link around a picture alone says nothing.
    if (!shown) return label;
    if (safeUrl(shown) !== href) return `${label} <${href}>`;
    // The text is the address itself: it stays unless only a part of it would be clickable.
    return linksInText(shown)[0] === href ? label : `<${href}>`;
}

/**
 * Follows the `<a>` tags and writes the addresses, `budget` characters of them at most. Only the
 * pieces of one link are ever joined: joining the whole text for each would take a hostile letter
 * minutes to read.
 */
function linkAddresses(budget: number) {
    let open: { href: string; from: number } | undefined;
    let room = budget;
    return (source: string, parts: string[]) => {
        if (!source.startsWith('/')) {
            const href = webAddress(source);
            open = href ? { href, from: parts.length } : undefined;
            return;
        }
        if (!open) return;
        const { href, from } = open;
        open = undefined;
        const label = parts.slice(from).join('');
        const written = linkText(href, label);
        const cost = written.length - label.length;
        if (cost > room) return;
        room -= cost;
        parts.length = from;
        parts.push(written);
    };
}

/**
 * Converts cleaned HTML to readable plain text; strips scripts, styles and comments.
 * A `linkBudget` writes the address behind the text of a link after it, in angle brackets.
 */
export function htmlToText(html: string, { linkBudget = 0 } = {}): string {
    const parts: string[] = [];
    let i = 0;
    let pre = 0;
    const address = linkBudget > 0 ? linkAddresses(linkBudget) : undefined;
    while (i < html.length) {
        const ch = html[i];
        if (ch !== '<') {
            const next = html.indexOf('<', i);
            const end = next === -1 ? html.length : next;
            // Outside <pre> a tab or a line break in the source is only a space.
            const raw = html.slice(i, end);
            parts.push(decodeEntities(pre > 0 ? raw : raw.replaceAll(/[\t\r\n]+/g, ' ')));
            i = end;
            continue;
        }
        if (html.startsWith('<!--', i)) {
            const close = html.indexOf('-->', i + 4);
            i = close === -1 ? html.length : close + 3;
            continue;
        }
        const close = tagEnd(html, i);
        if (close === -1) break;
        const source = html.slice(i + 1, close).trim();
        const tag = source.toLowerCase();
        const name = tag.replace(/^\//, '').split(/[\s/]/, 1)[0] ?? '';
        if (name === 'script' || name === 'style') {
            const closing = name === 'script' ? /<\/script\s*>/gi : /<\/style\s*>/gi;
            closing.lastIndex = close + 1;
            i = closing.test(html) ? closing.lastIndex : html.length;
            continue;
        }
        if (name === 'pre') pre = Math.max(0, pre + (tag.startsWith('/') ? -1 : 1));
        parts.push(separator(name, tag));
        // The tag as written: its address must keep its case.
        if (name === 'a') address?.(source, parts);
        i = close + 1;
    }
    return parts
        .join('')
        .split('\n')
        .map((line) =>
            line
                .replaceAll(/[ \r\u00A0]+/g, ' ')
                .replaceAll(/ ?\t ?/g, '\t')
                .trim(),
        )
        .join('\n')
        .replaceAll(/\n{3,}/g, '\n\n')
        .trim();
}
