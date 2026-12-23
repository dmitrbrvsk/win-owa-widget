import { clean } from './text';

export const agendaTags = [
    'div',
    'p',
    'br',
    'strong',
    'em',
    'u',
    's',
    'mark',
    'ul',
    'ol',
    'li',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'td',
    'th',
    'blockquote',
    'h1',
    'h2',
    'h3',
    'pre',
    'code',
] as const;
type AgendaTag = (typeof agendaTags)[number];
export type AgendaNode = string | { tag: AgendaTag; children: AgendaNode[] };

export function agendaTag(name: string): AgendaTag | undefined {
    if (name === 'b') return 'strong';
    if (name === 'i') return 'em';
    if (name === 'strike') return 's';
    return agendaTags.find((t) => t === name);
}

export function validateAgenda(input: unknown): AgendaNode[] {
    let budget = 4000;
    let remaining = 20_000;
    const parse = (nodes: unknown, depth: number): AgendaNode[] => {
        if (!Array.isArray(nodes) || nodes.length > budget || depth > 32)
            throw new Error('Слишком сложная повестка');
        const result: AgendaNode[] = [];
        for (const node of nodes) {
            budget -= 1;
            if (budget < 0) throw new Error('Слишком сложная повестка');
            if (typeof node === 'string') {
                remaining -= node.length;
                if (remaining < 0) throw new Error('Описание длиннее 20000 символов');
                result.push(clean(node, node.length));
            } else {
                const tag = agendaTags.find((t) => t === node?.tag);
                if (!tag) throw new Error('Недопустимый формат описания');
                const children = parse(node.children, depth + 1);
                if (tag === 'br' && children.length) throw new Error('Некорректный перенос строки');
                result.push({ tag, children });
            }
        }
        return result;
    };
    return parse(input, 0);
}

const blocks = new Set([
    'div',
    'p',
    'ul',
    'ol',
    'li',
    'blockquote',
    'h1',
    'h2',
    'h3',
    'pre',
    'table',
    'tr',
]);

/** Chromium can put the first line directly in the editor and wrap only later lines in divs. */
export function agendaText(nodes: AgendaNode[]): string {
    let output = '';
    for (const node of nodes) {
        if (typeof node === 'string') {
            output += node;
            continue;
        }
        if (node.tag === 'br') {
            output += '\n';
            continue;
        }
        const body = agendaText(node.children);
        if (node.tag === 'td' || node.tag === 'th') {
            output += `${body.trimEnd()}\t`;
            continue;
        }
        const block = blocks.has(node.tag);
        if (block && output && !output.endsWith('\n')) output += '\n';
        output += node.tag === 'tr' ? body.trimEnd() : body;
        if (block && !body.endsWith('\n')) output += '\n';
    }
    return output;
}
