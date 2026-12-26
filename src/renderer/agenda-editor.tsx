import { useLayoutEffect, useRef } from 'react';

import { type AgendaNode, agendaTag, agendaText } from '../shared/agenda';
import { type Dict, type Lang } from '../shared/i18n';
import { MAX_MEETING_BODY } from '../shared/validate';

import { type Form } from './create-form-state';

function readNodes(element: Element): AgendaNode[] {
    const children: AgendaNode[] = [];
    for (const node of element.childNodes) {
        if (node instanceof HTMLElement) {
            const tag = agendaTag(node.localName);
            const content = readNodes(node);
            if (tag) children.push({ tag, children: content });
            else children.push(...content);
        } else if (node.nodeType === Node.TEXT_NODE) children.push(node.textContent ?? '');
    }
    return children;
}

function domNode(node: AgendaNode): Node {
    if (typeof node === 'string') return document.createTextNode(node);
    const el = document.createElement(node.tag);
    el.append(...node.children.map(domNode));
    return el;
}

function placeCursor(target: Node) {
    const range = document.createRange();
    range.selectNodeContents(target);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
}

function newRow(body: HTMLTableSectionElement, columns: number) {
    const row = body.insertRow();
    for (let i = 0; i < columns; i++) row.insertCell().append(document.createElement('br'));
    return row;
}

function moveBetweenCells(editor: HTMLElement, back: boolean) {
    const anchor = window.getSelection()?.anchorNode;
    const cell = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest('td');
    const body = cell?.closest('tbody');
    if (!body || !cell || !editor.contains(body)) return false;
    const cells = [...body.querySelectorAll('td')];
    const next = cells[cells.indexOf(cell) + (back ? -1 : 1)];
    if (!next && back) return false;
    placeCursor(next ?? newRow(body, body.rows[0].cells.length).cells[0]);
    return true;
}

const commands = [
    ['bold', 'Bold', 'Полужирный', 'B'],
    ['italic', 'Italic', 'Курсив', 'I'],
    ['underline', 'Underline', 'Подчеркнутый', 'U'],
    ['insertUnorderedList', 'Bullet list', 'Маркированный список', '• ≡'],
    ['insertOrderedList', 'Numbered list', 'Нумерованный список', '1. ≡'],
    ['table', 'Insert table', 'Вставить таблицу', '⊞'],
    ['removeFormat', 'Clear formatting', 'Очистить форматирование', 'Tx'],
] as const;

interface EditorProps {
    form: Form;
    t: Dict;
    lang: Lang;
    locked: boolean;
    patch: (value: Partial<Form>) => void;
}

export function AgendaEditor({ form, t, lang, patch, locked }: EditorProps) {
    const ru = lang === 'ru';
    const ref = useRef<HTMLDivElement>(null);
    const rendered = useRef<AgendaNode[] | undefined>(undefined);
    const opened = useRef(false);
    const { agenda, body } = form;
    useLayoutEffect(() => {
        if (agenda && ref.current && rendered.current !== agenda) {
            ref.current.replaceChildren(...agenda.map(domNode));
            // Take the focus only when the person opened the toolbar, not when a meeting was loaded.
            if (opened.current) {
                ref.current.focus();
                placeCursor(ref.current);
            }
            opened.current = false;
        }
        rendered.current = agenda;
    }, [agenda]);
    function read() {
        if (!ref.current) return;
        const nodes = readNodes(ref.current);
        rendered.current = nodes;
        patch({ agenda: nodes, body: agendaText(nodes).trim() });
    }
    function command(name: string) {
        const editor = ref.current;
        const selection = window.getSelection();
        if (!editor || !selection || locked) return;
        editor.focus();
        if (!editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode))
            placeCursor(editor);
        const range = selection.getRangeAt(0);
        if (name === 'table') {
            const table = document.createElement('table');
            const tbody = table.createTBody();
            for (let i = 0; i < 3; i++) newRow(tbody, 2);
            let anchor = range.endContainer;
            while (anchor !== editor && anchor.parentNode && anchor.parentNode !== editor)
                anchor = anchor.parentNode;
            if (anchor.parentNode === editor && anchor instanceof HTMLElement) anchor.after(table);
            else {
                range.collapse(false);
                range.insertNode(table);
            }
            table.after(document.createElement('br'));
            placeCursor(table.rows[0].cells[0]);
        } else if (document.execCommand) {
            // Chromium maintains the selection and native undo stack for these editing actions.
            document.execCommand('styleWithCSS', false, 'false');
            document.execCommand(name, false);
        } else if (!range.collapsed) {
            const tag = (
                { bold: 'strong', italic: 'em', underline: 'u' } as Record<string, string>
            )[name];
            if (!tag) return;
            const wrapper = document.createElement(tag);
            wrapper.append(range.extractContents());
            range.insertNode(wrapper);
            range.selectNodeContents(wrapper);
        }
        read();
    }
    if (!agenda)
        return (
            <div className='agenda-plain'>
                <button
                    className='btn compact agenda-toggle'
                    type='button'
                    disabled={body.length > MAX_MEETING_BODY}
                    onClick={() => {
                        opened.current = true;
                        patch({ agenda: [body] });
                    }}
                >
                    {ru ? 'Форматировать повестку' : 'Format agenda'}
                </button>
                <textarea
                    id='cm-body'
                    className='field wide body'
                    rows={6}
                    value={body}
                    aria-describedby={form.bodyTruncated ? 'cm-body-limit' : undefined}
                    maxLength={MAX_MEETING_BODY}
                    placeholder={t.bodyPlaceholder}
                    onChange={(e) => patch({ body: e.target.value })}
                />
            </div>
        );
    return (
        <div className='agenda-box'>
            <div
                className='agenda-toolbar'
                role='group'
                aria-label={ru ? 'Форматирование' : 'Formatting'}
            >
                {commands.map(([name, en, label, glyph]) => (
                    <button
                        type='button'
                        key={name}
                        className={`btn compact agenda-${name}`}
                        title={ru ? label : en}
                        aria-label={ru ? label : en}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => command(name)}
                    >
                        {glyph}
                    </button>
                ))}
                <button
                    type='button'
                    className='btn compact'
                    onClick={() => patch({ agenda: undefined })}
                >
                    {ru ? 'Обычный текст' : 'Plain text'}
                </button>
            </div>
            <div
                id='cm-body'
                className='agenda-view'
                ref={ref}
                role='textbox'
                tabIndex={locked ? -1 : 0}
                aria-multiline='true'
                aria-label={t.fieldBody}
                contentEditable={!locked}
                onInput={read}
                onKeyDown={(e) => {
                    if (
                        !locked &&
                        e.key === 'Tab' &&
                        moveBetweenCells(e.currentTarget, e.shiftKey)
                    ) {
                        e.preventDefault();
                        read();
                    }
                }}
                onDrop={(e) => e.preventDefault()}
                onPaste={(e) => {
                    e.preventDefault();
                    document.execCommand(
                        'insertText',
                        false,
                        e.clipboardData.getData('text/plain'),
                    );
                }}
            />
            {form.editId && form.formatted && (
                <p className='hint'>
                    {ru
                        ? 'Если изменить описание, картинки, цвета и шрифты из исходного письма не сохранятся.'
                        : 'If you change the description, images, colors and fonts from the original will not be kept.'}
                </p>
            )}
            {body.length > MAX_MEETING_BODY && (
                <span role='alert' className='field-error'>
                    {body.length} / {MAX_MEETING_BODY}
                </span>
            )}
        </div>
    );
}
