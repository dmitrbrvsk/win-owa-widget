// Plain text from an HTML message body. Decode only bounded entity names and numeric references.
import { isHttpLink, safeUrl } from './meeting-url';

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

/** Follows the `<a>` tags and tells what to add after a link so that where it leads is not lost. */
function linkAddresses() {
    let open: { href: string | null; from: number } | undefined;
    return (source: string, out: string) => {
        if (!source.startsWith('/')) {
            open = { href: webAddress(source), from: out.length };
            return '';
        }
        const { href, from } = open ?? { href: null, from: 0 };
        open = undefined;
        const shown = out.slice(from).trim();
        // A link around a picture alone says nothing; one that shows its address says it all.
        return href && shown && safeUrl(shown) !== href ? ` <${href}>` : '';
    };
}

/**
 * Converts cleaned HTML to readable plain text; strips scripts, styles and comments.
 * With `links` the address behind the text of a link is written after it.
 */
export function htmlToText(html: string, { links = false } = {}): string {
    let out = '';
    let i = 0;
    let pre = 0;
    const address = linkAddresses();
    while (i < html.length) {
        const ch = html[i];
        if (ch !== '<') {
            const next = html.indexOf('<', i);
            const end = next === -1 ? html.length : next;
            // Outside <pre> a tab or a line break in the source is only a space.
            const raw = html.slice(i, end);
            out += decodeEntities(pre > 0 ? raw : raw.replaceAll(/[\t\r\n]+/g, ' '));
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
        out += separator(name, tag);
        // The tag as written: its address must keep its case.
        if (links && name === 'a') out += address(source, out);
        i = close + 1;
    }
    return out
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
