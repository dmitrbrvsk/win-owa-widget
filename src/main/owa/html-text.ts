import { tagEnd } from '../../shared/html-text';

const ENTITIES: Record<string, string> = {
    nbsp: ' ',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    '#39': "'",
    laquo: '«',
    raquo: '»',
    ldquo: '“',
    rdquo: '”',
    bdquo: '„',
    lsquo: '‘',
    rsquo: '’',
    sbquo: '‚',
    mdash: '—',
    ndash: '–',
    hellip: '…',
    bull: '•',
    middot: '·',
    ensp: ' ',
    emsp: ' ',
    thinsp: ' ',
    shy: '',
    sect: '§',
    deg: '°',
    plusmn: '±',
    times: '×',
    euro: '€',
    copy: '©',
    reg: '®',
    trade: '™',
    larr: '←',
    rarr: '→',
};

/** Bodies come from strangers; nothing below may take more than linear time on hostile input. */
const MAX_BODY_CHARS = 400_000;

const HIDDEN_BLOCKS = new Map([
    ['script', /<\/script\s*>/gi],
    ['style', /<\/style\s*>/gi],
    ['head', /<\/head\s*>/gi],
]);

function linkTarget(tag: string) {
    if (tag.length > 4000) return;
    // Skip quoted values so text in a title cannot supply the href.
    for (const match of tag.matchAll(
        /"[^"]*"|'[^']*'|\shref\s*=\s*(?:"(https?:[^"<>]+)"|'(https?:[^'<>]+)')/gi,
    )) {
        const href = match[1] ?? match[2];
        if (href) return href;
    }
}

function separator(name: string) {
    if (name === 'br' || /^\/(p|div|tr|li|h[1-6])$/.test(name)) return '\n';
    if (name === 'li') return '• ';
    if (name === '/td' || name === '/th') return '\t';
    return '';
}

/** Collect text directly from the original string. Case folding the entire body can shift offsets. */
function visibleText(html: string): string {
    const parts: string[] = [];
    let link: { start: number; href: string } | undefined;
    let pos = 0;
    while (pos < html.length) {
        const start = html.indexOf('<', pos);
        if (start === -1) {
            parts.push(html.slice(pos));
            break;
        }
        parts.push(html.slice(pos, start));
        if (html.startsWith('<!--', start)) {
            const end = html.indexOf('-->', start + 4);
            if (end === -1) break;
            pos = end + 3;
            continue;
        }
        if (!/[a-z/!?]/i.test(html[start + 1] ?? '')) {
            parts.push('<');
            pos = start + 1;
            continue;
        }
        const end = tagEnd(html, start);
        if (end < 0) {
            // Incomplete tags such as a trailing "<a" are visible plain text.
            const tail = html.slice(start);
            if (!/^<(script|style|head)(?=[\s/]|$)/i.test(tail)) parts.push(tail);
            break;
        }
        pos = end + 1;
        const tag = html.slice(start + 1, end);
        const name = /^\/?[a-z][\w:-]*(?=[\s/]|$)/i.exec(tag)?.[0].toLowerCase() ?? '';
        const closing = HIDDEN_BLOCKS.get(name);
        if (closing) {
            closing.lastIndex = pos;
            if (!closing.test(html)) break;
            pos = closing.lastIndex;
        } else if (name === 'a') {
            const href = linkTarget(tag);
            link = href ? { start: parts.length, href } : undefined;
        } else if (name === '/a' && link) {
            const label = parts.splice(link.start).join('').trim();
            parts.push(label && label !== link.href ? `${label} (${link.href})` : link.href);
            link = undefined;
        } else parts.push(separator(name));
    }
    return parts.join('');
}

/** Plain text only. Decoded entities can contain literal angle brackets. */
export function htmlToText(input: string): string {
    const decodedText = visibleText(input.slice(0, MAX_BODY_CHARS)).replaceAll(
        /&(#?\w{1,12});/g,
        (m, e: string) => {
            if (Object.hasOwn(ENTITIES, e)) return ENTITIES[e];
            if (e.startsWith('#')) {
                const code =
                    e[1]?.toLowerCase() === 'x'
                        ? Number.parseInt(e.slice(2), 16)
                        : Number.parseInt(e.slice(1), 10);
                return Number.isInteger(code) && code > 0 && code <= 0x10_ff_ff
                    ? String.fromCodePoint(code)
                    : m;
            }
            return m;
        },
    );
    // Line by line: a regex for "spaces before a newline" rescans a long run of spaces from every position.
    return decodedText
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .replaceAll(/\n{3,}/g, '\n\n')
        .trim();
}
