import { type DefaultTreeAdapterTypes, parseFragment } from 'parse5';

import { type AgendaNode, agendaTag, agendaText, mergeText } from '../../shared/agenda';
import { safeUrl } from '../../shared/meeting-url';
import { clean } from '../../shared/text';

import { escapeXml } from './payloads';

const hidden = new Set([
    'head',
    'title',
    'script',
    'style',
    'noscript',
    'iframe',
    'object',
    'svg',
    'math',
    'template',
    'form',
]);
const structural = new Set(['table', 'tbody', 'thead', 'tfoot', 'tr', 'ul', 'ol']);

export function isHtmlBody(body: Record<string, unknown> | undefined, value: string) {
    const type = body?.BodyType;
    return typeof type === 'string'
        ? type.toLowerCase() === 'html'
        : /<\/?[a-z][^<>]{0,200}>/i.test(value.slice(0, 50_000));
}

function appendLink(children: AgendaNode[], raw?: string) {
    const href = raw?.trim() ?? '';
    const url = /^https?:\/\/[^/]/i.test(href) ? safeUrl(href) : null;
    if (url && agendaText(children) !== url) children.push(` (${url})`);
}

function formatSpan(nodes: AgendaNode[], style: string) {
    let children = nodes;
    if (/font-weight:\s*(?:bold|[7-9]00)/i.test(style)) children = [{ tag: 'strong', children }];
    if (/font-style:\s*italic/i.test(style)) children = [{ tag: 'em', children }];
    if (/background(?:-color)?:\s*(?:yellow|#ffff00)/i.test(style))
        children = [{ tag: 'mark', children }];
    return children;
}

const inline = new Set(['strong', 'em', 'u', 's', 'mark', 'code']);
const breaksLine = (node?: AgendaNode) => typeof node === 'object' && !inline.has(node.tag);

/**
 * Line breaks and indents in HTML source are not line breaks on screen. The editor keeps white space
 * as typed, so without this they would come back to Exchange as empty lines. Non-breaking spaces stay.
 */
function collapseSpace(nodes: AgendaNode[], block: boolean): AgendaNode[] {
    const out: AgendaNode[] = [];
    for (const [i, node] of nodes.entries()) {
        if (typeof node !== 'string') {
            out.push(
                node.tag === 'pre'
                    ? node
                    : { ...node, children: collapseSpace(node.children, breaksLine(node)) },
            );
            continue;
        }
        let text = node.replaceAll(/[\t\n\f\r ]+/g, ' ');
        if (i ? breaksLine(nodes[i - 1]) : block) text = text.replace(/^ /, '');
        if (i < nodes.length - 1 ? breaksLine(nodes[i + 1]) : block) text = text.replace(/ $/, '');
        if (text) out.push(text);
    }
    return out;
}

/** Only inert text and known structural tags leave the main process. No HTML, CSS or attributes. */
export function readAgenda(html: string): AgendaNode[] | undefined {
    if (html.length > 200_000 || html.split('<', 4001).length > 4000) return undefined;
    let left = 4000;
    let rich = false;
    const visit = (
        nodes: DefaultTreeAdapterTypes.ChildNode[],
        depth: number,
        parent: string,
    ): AgendaNode[] => {
        if (depth > 32) throw new Error('Deep agenda');
        const parts: AgendaNode[] = [];
        for (const node of nodes) {
            left -= 1;
            if (left < 0) throw new Error('Large agenda');
            if ('value' in node) {
                const text = clean(node.value, 100_000);
                if (text.trim() || !structural.has(parent)) parts.push(text);
            } else if ('tagName' in node && !hidden.has(node.tagName)) {
                const attr = (name: string) => node.attrs.find((a) => a.name === name)?.value;
                const style = attr('style') ?? '';
                if (
                    attr('hidden') !== undefined ||
                    /(?:display:\s*none|visibility:\s*hidden)/i.test(style)
                )
                    continue;
                const tag = agendaTag(node.tagName);
                let children = visit(node.childNodes, depth + 1, node.tagName);
                if (node.tagName === 'a') {
                    appendLink(children, attr('href'));
                }
                if (node.tagName === 'span') {
                    const formatted = formatSpan(children, style);
                    if (formatted !== children) rich = true;
                    children = formatted;
                }
                if (tag) {
                    if (!['div', 'p', 'br'].includes(tag)) rich = true;
                    parts.push({ tag, children });
                } else parts.push(...children);
            }
        }
        return parts;
    };
    try {
        const result = visit(parseFragment(html).childNodes, 0, '');
        return rich ? collapseSpace(mergeText(result), true) : undefined;
    } catch {
        return undefined;
    }
}

/** Serialize only verified nodes. Text is escaped here for HTML, then again for the SOAP envelope. */
function agendaHtml(nodes: AgendaNode[]): string {
    return nodes
        .map((node) => {
            if (typeof node === 'string') return escapeXml(node).replaceAll('\n', '<br>');
            const { tag, children } = node;
            if (tag === 'br') return '<br>';
            const attrs = tag === 'table' ? ' border="1" cellspacing="0" cellpadding="5"' : '';
            return `<${tag}${attrs}>${agendaHtml(children)}</${tag}>`;
        })
        .join('');
}
export function meetingBody(
    meeting: { body: string; agenda?: AgendaNode[] },
    encode: (text: string) => string,
) {
    if (meeting.agenda)
        return `<t:Body BodyType="HTML">${encode(agendaHtml(meeting.agenda))}</t:Body>`;
    return `<t:Body BodyType="Text">${encode(meeting.body)}</t:Body>`;
}
