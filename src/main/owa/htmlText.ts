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

/** Drops `<name …>…</name>` blocks with indexOf, so an unclosed tag cannot trigger repeated rescans. */
function removeBlocks(html: string, name: string): string {
    const lower = html.toLowerCase();
    const open = `<${name}`;
    const close = `</${name}>`;
    let out = '';
    let pos = 0;
    for (;;) {
        let a = lower.indexOf(open, pos);
        // `<head` also begins `<header>`, which is ordinary text.
        while (a >= 0 && !/[\s/>]/.test(lower[a + open.length] ?? '>'))
            a = lower.indexOf(open, a + open.length);
        if (a === -1) break;
        const b = lower.indexOf(close, a);
        out += html.slice(pos, a);
        if (b === -1) {
            pos = html.length; // never closed: everything after it is part of the block
            break;
        }
        pos = b + close.length;
    }
    return out + html.slice(pos);
}

/** `<a href="https://…">label</a>` → `label (https://…)`, in one pass with indexOf so unclosed tags cost nothing extra. */
function linkText(html: string): string {
    const lower = html.toLowerCase();
    let out = '';
    let pos = 0;
    let gt = -2; // next '>' at or after the current anchor (-1: there is none, so there is no further tag at all)
    let close = -2; // next '</a>'
    for (;;) {
        let a = lower.indexOf('<a', pos);
        while (a >= 0 && !/\s/.test(lower[a + 2] ?? '')) a = lower.indexOf('<a', a + 2);
        if (a < 0) break;
        if (gt !== -1 && gt < a) gt = lower.indexOf('>', a);
        if (gt < 0) break;
        const tag = html.slice(a, gt + 1);
        const href =
            tag.length <= 4000 && !tag.includes('<', 1)
                ? /\shref="(https?:[^"<>]+)"/i.exec(tag)?.[1]
                : undefined;
        if (href === undefined) {
            out += html.slice(pos, a + 2);
            pos = a + 2;
            continue;
        }
        if (close !== -1 && close < gt) close = lower.indexOf('</a>', gt);
        if (close < 0) break; // never closed, and no later anchor can be closed either
        const label = html
            .slice(gt + 1, close)
            .replaceAll(/<[^<>]*>/g, '')
            .trim();
        out += html.slice(pos, a) + (label && label !== href ? `${label} (${href})` : href);
        pos = close + 4;
    }
    return out + html.slice(pos);
}

export function htmlToText(input: string): string {
    let html = input.length > MAX_BODY_CHARS ? input.slice(0, MAX_BODY_CHARS) : input;
    for (const tag of ['script', 'style', 'head']) html = removeBlocks(html, tag);
    const decodedText = linkText(html)
        .replaceAll(/<br\s{0,16}\/?>/gi, '\n')
        .replaceAll(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
        .replaceAll(/<li[^<>]*>/gi, '• ')
        .replaceAll(/<\/t[dh]>/gi, '\t')
        .replaceAll(/<[^<>]*>/g, '')
        .replaceAll(/&(#?\w{1,12});/g, (m, e: string) => {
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
        });
    // Line by line: a regex for "spaces before a newline" rescans a long run of spaces from every position.
    return decodedText
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .replaceAll(/\n{3,}/g, '\n\n')
        .trim();
}
