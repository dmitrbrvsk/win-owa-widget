// ---------- The answer ----------

/** A real answer is a few KB per person; what is read of a bigger one stops here. */
const MAX_XML = 6 * 1024 * 1024;

const MAX_TAG = 4000;

export const MAX_DEPTH = 64;

const MAX_TOKENS = 600_000;

/** A subject is shown at MAX_SUBJECT characters; what is read of it before cleaning is bounded too. */
export const MAX_SUBJECT_SOURCE = 2000;

type Token =
    | { kind: 'open'; name: string; attrs: string; selfClosing: boolean }
    | { kind: 'close'; name: string }
    | { kind: 'text'; text: string };

const ENTITY = /&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g;

function decodeEntities(s: string): string {
    if (!s.includes('&')) return s;
    return s.replaceAll(ENTITY, (m, e: string) => {
        switch (e) {
            case 'amp':
                return '&';
            case 'lt':
                return '<';
            case 'gt':
                return '>';
            case 'quot':
                return '"';
            case 'apos':
                return "'";
        }
        const code =
            e[1] === 'x' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
        return Number.isInteger(code) &&
            code > 0 &&
            code <= 0x10_ff_ff &&
            (!(code >= 0xd8_00) || !(code <= 0xdf_ff))
            ? String.fromCodePoint(code)
            : m;
    });
}

/** The part of a tag name after the namespace prefix. */
const localName = (name: string) => name.slice(name.lastIndexOf(':') + 1);

/**
 * A forward-only tokenizer. Every step moves `pos` past what it looked at, and a missing closing
 * character ends the scan instead of being searched for again from the next "<".
 */
export function* tokens(xml: string): Generator<Token> {
    const text = xml.length > MAX_XML ? xml.slice(0, MAX_XML) : xml;
    let pos = 0;
    let count = 0;
    while (pos < text.length && count < MAX_TOKENS) {
        count += 1;
        const lt = text.indexOf('<', pos);
        if (lt === -1) return;
        if (lt > pos) yield { kind: 'text', text: decodeEntities(text.slice(pos, lt)) };
        if (text.startsWith('<!--', lt)) {
            const end = text.indexOf('-->', lt + 4);
            if (end === -1) return;
            pos = end + 3;
        } else if (text.startsWith('<![CDATA[', lt)) {
            const end = text.indexOf(']]>', lt + 9);
            if (end === -1) return;
            yield { kind: 'text', text: text.slice(lt + 9, end) };
            pos = end + 3;
        } else if (text.startsWith('<?', lt)) {
            const end = text.indexOf('?>', lt + 2);
            if (end === -1) return;
            pos = end + 2;
        } else if (text.startsWith('<!', lt)) {
            const end = text.indexOf('>', lt + 2);
            if (end === -1) return;
            pos = end + 1;
        } else {
            const gt = text.indexOf('>', lt + 1);
            if (gt === -1) return;
            pos = gt + 1;
            if (gt - lt > MAX_TAG) continue; // not a tag of any protocol: skipped whole, never rescanned
            const inner = text.slice(lt + 1, gt);
            if (inner.startsWith('/')) {
                yield { kind: 'close', name: localName(inner.slice(1).trim()) };
                continue;
            }
            const selfClosing = inner.endsWith('/');
            const body = selfClosing ? inner.slice(0, -1) : inner;
            let n = 0;
            while (n < body.length && !/\s/.test(body[n])) n += 1;
            yield {
                kind: 'open',
                name: localName(body.slice(0, n)),
                attrs: body.slice(n),
                selfClosing,
            };
        }
    }
}
