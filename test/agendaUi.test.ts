// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/Calendar';
import { Create } from '../src/renderer/Create';

import { demo, press, tick } from './demoScreen';
import { click, key, render, t } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it('displays the agenda as a table and a formatted list, with literal markup escaped', async () => {
    const { api, snap } = await demo();
    vi.spyOn(api, 'getDetails').mockResolvedValue({
        attendees: [],
        bodyText: 'fallback',
        agenda: [
            {
                tag: 'table',
                children: [
                    {
                        tag: 'tbody',
                        children: [{ tag: 'tr', children: [{ tag: 'td', children: ['A & B'] }] }],
                    },
                ],
            },
            {
                tag: 'ul',
                children: [{ tag: 'li', children: [{ tag: 'strong', children: ['<img src=x>'] }] }],
            },
        ],
    });
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main', 1);
    await tick();
    expect(document.querySelector('.detail table td')?.textContent).toBe('A & B');
    expect(document.querySelector('.detail ul li strong')?.textContent).toBe('<img src=x>');
    expect(document.querySelector('.detail img')).toBeNull();
});

it('keeps the plain editor and formatting button in the same form column', async () => {
    const { snap } = await demo();
    await render(h(Create, { snap }));
    await tick();
    const row = document.querySelector('label[for="cm-body"]')!.parentElement!;
    expect(row.children).toHaveLength(2);
    expect(row.querySelector(':scope > .agenda-plain > .agenda-toggle')).not.toBeNull();
    expect(row.querySelector(':scope > .agenda-plain > textarea#cm-body')).not.toBeNull();
});

it('formats selected agenda text and inserts a table before saving a meeting', async () => {
    const { api, snap } = await demo();
    const create = vi.spyOn(api, 'createMeeting');
    vi.spyOn(api, 'getCreatePrefill').mockResolvedValue({ title: 'Weekly', body: 'Budget' });
    create.mockResolvedValue({ status: 'cancelled' });
    await render(h(Create, { snap }));
    await tick();
    await click('Format agenda');
    const editor = document.querySelector<HTMLElement>('[contenteditable="true"]')!;
    const range = document.createRange();
    range.selectNodeContents(editor);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await click('Bold');
    expect(editor.querySelector('strong,b')?.textContent).toBe('Budget');
    window.getSelection()!.collapseToEnd();
    await click('Insert table');
    expect(editor.querySelectorAll('td').length).toBeGreaterThan(1);
    await click(t.saveMeeting);
    expect(create.mock.calls[0][0].agenda).toContainEqual({
        tag: 'strong',
        children: ['Budget'],
    });
});

it('moves to the next cell on Tab and adds a row at the end of the table', async () => {
    const { api, snap } = await demo();
    vi.spyOn(api, 'getCreatePrefill').mockResolvedValue({ title: 'Weekly', body: 'Budget' });
    await render(h(Create, { snap }));
    await tick();
    await click('Format agenda');
    await click('Insert table');
    const editor = document.querySelector<HTMLElement>('[contenteditable="true"]')!;
    const cells = editor.querySelectorAll('td');
    await key(editor, 'Tab');
    expect(cells[1].contains(window.getSelection()!.anchorNode)).toBe(true);
    window.getSelection()!.collapse(cells[cells.length - 1], 0);
    await key(editor, 'Tab');
    expect(editor.querySelectorAll('td')).toHaveLength(cells.length + 2);
    await click('Plain text');
    expect(document.querySelector<HTMLTextAreaElement>('#cm-body')?.value).toContain('Budget');
});
it('limits clickable links across the entire rich agenda and preserves the remaining text', async () => {
    const { api, snap } = await demo();
    vi.spyOn(api, 'getDetails').mockResolvedValue({
        attendees: [],
        agenda: [
            { tag: 'strong', children: ['https://example.org/doc'] },
            'x'.repeat(7000),
            { tag: 'em', children: ['https://example.org/end'] },
        ],
    });
    await render(h(Calendar, { snap }));
    await press('.timeline-meeting-main', 1);
    await tick();
    const view = document.querySelector('.agenda-view')!;
    expect(view.querySelectorAll('a')).toHaveLength(1);
    expect(view.textContent).toContain('https://example.org/end');
});

it('preserves line breaks from Enter when the user switches back to plain text', async () => {
    const { api, snap } = await demo();
    vi.spyOn(api, 'getCreatePrefill').mockResolvedValue({ title: 'Weekly', body: 'Budget' });
    await render(h(Create, { snap }));
    await tick();
    await click('Format agenda');
    const editor = document.querySelector<HTMLElement>('[contenteditable="true"]')!;
    const second = document.createElement('div');
    second.textContent = 'Review';
    editor.append(second);
    await act(async () => {
        editor.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('Plain text');
    expect(document.querySelector<HTMLTextAreaElement>('#cm-body')?.value).toBe('Budget\nReview');
});

it('retains a formatted description from the browser demo editor across subsequent title edits', async () => {
    const { api, snap } = await demo();
    const event = snap.events.find((e) => e.isOrganizer)!;
    const agenda = [{ tag: 'strong' as const, children: ['New text'] }];
    const draft = {
        id: event.id,
        title: event.title,
        body: 'New text',
        recurrence: { kind: 'none' as const },
        start: event.start,
        end: event.end,
        location: '',
        requiredAttendees: [],
        optionalAttendees: [],
    };
    await api.editMeeting({ ...draft, agenda });
    expect(await api.getDetails(event.id)).toMatchObject({ agenda });
    await api.editMeeting({ ...draft, title: 'Renamed' });
    expect(await api.getDetails(event.id)).toMatchObject({ agenda });
    await api.editMeeting({ ...draft, body: 'Plain' });
    expect((await api.getDetails(event.id)).agenda).toBeUndefined();
});

it('opens a formatted meeting for editing with its table, without taking the focus or losing it on save', async () => {
    const { api, snap } = await demo();
    const agenda = [
        {
            tag: 'table' as const,
            children: [
                {
                    tag: 'tbody' as const,
                    children: [
                        {
                            tag: 'tr' as const,
                            children: [{ tag: 'td' as const, children: ['A1'] }],
                        },
                    ],
                },
            ],
        },
        { tag: 'ul' as const, children: [{ tag: 'li' as const, children: ['Risks'] }] },
    ];
    const edit = vi.spyOn(api, 'editMeeting').mockResolvedValue({ status: 'cancelled' });
    vi.spyOn(api, 'getCreatePrefill').mockResolvedValue({
        editId: 'meeting',
        title: 'Weekly',
        body: 'A1\n• Risks',
        agenda,
    });
    await render(h(Create, { snap }));
    await tick();
    const editor = document.querySelector<HTMLElement>('[contenteditable="true"]')!;
    expect(editor.querySelector('table td')?.textContent).toBe('A1');
    expect(document.activeElement).not.toBe(editor);
    expect(document.body.textContent).toContain('images, colors and fonts');
    await click(t.editSave);
    expect(edit.mock.calls[0][0].agenda).toEqual(agenda);
    await click('Plain text');
    await click(t.editSave);
    expect(edit.mock.calls[1][0].agenda).toEqual(['A1\n• Risks']);
});
