// Plain text from an HTML message body. Decode only bounded entity names and numeric references.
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

/** Converts cleaned HTML to readable plain text; strips scripts, styles and comments. */
export function htmlToText(html: string): string {
    let out = '';
    let i = 0;
    let pre = 0;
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
        const tag = html
            .slice(i + 1, close)
            .trim()
            .toLowerCase();
        const name = tag.replace(/^\//, '').split(/[\s/]/, 1)[0] ?? '';
        if (name === 'script' || name === 'style') {
            const closing = name === 'script' ? /<\/script\s*>/gi : /<\/style\s*>/gi;
            closing.lastIndex = close + 1;
            i = closing.test(html) ? closing.lastIndex : html.length;
            continue;
        }
        if (name === 'pre') pre = Math.max(0, pre + (tag.startsWith('/') ? -1 : 1));
        if (BLOCK.has(name)) out += '\n';
        // Cells of one row stay on one line.
        if (tag === '/td' || tag === '/th') out += '\t';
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
