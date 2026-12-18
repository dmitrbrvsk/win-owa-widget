// Plain text from an HTML message body. Linear single pass, no regular expressions.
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
    let out = '';
    for (let i = 0; i < text.length; i++) {
        if (text[i] !== '&') {
            out += text[i];
            continue;
        }
        const end = text.indexOf(';', i);
        if (end === -1 || end - i > 12) {
            out += text[i];
            continue;
        }
        const name = text.slice(i + 1, end);
        if (name.startsWith('#x') || name.startsWith('#X')) {
            const code = Number.parseInt(name.slice(2), 16);
            out +=
                Number.isFinite(code) && code > 0 && code <= 0x10_ff_ff
                    ? String.fromCodePoint(code)
                    : ' ';
        } else if (name.startsWith('#')) {
            const code = Number.parseInt(name.slice(1), 10);
            out +=
                Number.isFinite(code) && code > 0 && code <= 0x10_ff_ff
                    ? String.fromCodePoint(code)
                    : ' ';
        } else {
            out += ENTITIES[name.toLowerCase()] ?? text.slice(i, end + 1);
        }
        i = end;
    }
    return out;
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
]);

/** Converts cleaned HTML to readable plain text; strips scripts, styles and comments. */
export function htmlToText(html: string): string {
    let out = '';
    let i = 0;
    while (i < html.length) {
        const ch = html[i];
        if (ch !== '<') {
            const next = html.indexOf('<', i);
            const end = next === -1 ? html.length : next;
            out += decodeEntities(html.slice(i, end));
            i = end;
            continue;
        }
        if (html.startsWith('<!--', i)) {
            const close = html.indexOf('-->', i + 4);
            i = close === -1 ? html.length : close + 3;
            continue;
        }
        const close = html.indexOf('>', i);
        if (close === -1) break;
        const tag = html
            .slice(i + 1, close)
            .trim()
            .toLowerCase();
        const name = tag.replace(/^\//, '').split(/[\s/]/, 1)[0] ?? '';
        if (name === 'script' || name === 'style') {
            const stop = html.toLowerCase().indexOf(`</${name}`, close);
            const end = stop === -1 ? html.length : html.indexOf('>', stop);
            i = end < 0 ? html.length : end + 1;
            continue;
        }
        if (BLOCK.has(name)) out += '\n';
        i = close + 1;
    }
    return out
        .split('\n')
        .map((line) => line.replaceAll(/[ \t]+/g, ' ').trim())
        .join('\n')
        .replaceAll(/\n{3,}/g, '\n\n')
        .trim();
}
