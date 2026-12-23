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

const MAX_AGENDA_TEXT = 20_000;

export function validateAgenda(input: unknown): AgendaNode[] {
    let budget = 4000;
    let remaining = MAX_AGENDA_TEXT;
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

/** Editing splits and joins text nodes without changing what is shown. */
export function mergeText(nodes: AgendaNode[]): AgendaNode[] {
    const out: AgendaNode[] = [];
    for (const node of nodes) {
        const last = out.at(-1);
        if (typeof node !== 'string') out.push({ ...node, children: mergeText(node.children) });
        else if (typeof last === 'string') out[out.length - 1] = last + node;
        else if (node) out.push(node);
    }
    return out;
}

/** The formatted description the form can open and save again, or `undefined` when it exceeds the limits of the form. */
export function editableAgenda(agenda: AgendaNode[] | undefined): AgendaNode[] | undefined {
    if (!agenda) return undefined;
    try {
        const nodes = validateAgenda(agenda);
        const text = agendaText(nodes);
        return text.trim() && text.length <= MAX_AGENDA_TEXT ? nodes : undefined;
    } catch {
        return undefined;
    }
}

interface Description {
    body: string;
    agenda?: AgendaNode[];
}
const tidyBody = (text: string) => text.replaceAll(/\r\n?/g, '\n').trim();

/** Rewriting an untouched Exchange body would discard styles that the form does not show. */
export function descriptionChanged(before: Description, after: Description): boolean {
    const original = editableAgenda(before.agenda);
    if (original && after.agenda)
        return JSON.stringify(mergeText(original)) !== JSON.stringify(mergeText(after.agenda));
    // The form got plain text. Opening the toolbar only wraps it in a one-element array.
    return (
        !!after.agenda?.some((node) => typeof node !== 'string') ||
        tidyBody(before.body) !== tidyBody(after.body)
    );
}
