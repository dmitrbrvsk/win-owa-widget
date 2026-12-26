// @vitest-environment jsdom
import { act, createElement as h, type DragEvent } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/calendar';
import {
    calendarDragProps,
    calendarDropProps,
    ReschedulePreview,
    ResizeHandle,
} from '../src/renderer/calendar-drag';
import styles from '../src/renderer/styles.css?raw';

import { demo, element, press } from './demoScreen';
import { click, key, meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
function applyCalendarStyles() {
    const style = document.createElement('style');
    style.textContent = styles;
    document.body.append(style);
}

const day = new Date(2027, 0, 11);
const event = {
    ...meeting,
    isOrganizer: true,
    changeKey: 'k',
    start: new Date(2027, 0, 11, 10).toISOString(),
    end: new Date(2027, 0, 11, 11).toISOString(),
};
function drag(y: number, text = '') {
    const transfer = new Map<string, string>();
    const dataTransfer = {
        types: [] as string[],
        setData: (k: string, v: string) => {
            transfer.set(k, v);
            dataTransfer.types.push(k);
        },
        getData: (k: string) => transfer.get(k) ?? text,
    };
    return {
        clientY: y,
        currentTarget: document.createElement('div'),
        preventDefault: vi.fn(),
        dataTransfer,
    } as unknown as DragEvent<HTMLElement>;
}
it('subtracts the grab offset before proposing the new time', () => {
    // Arrange
    const source = calendarDragProps(event, day, 60, true);
    const propose = vi.fn();
    const target = calendarDropProps([event], day, 480, 60, propose);
    const start = drag(15);
    const end = { ...start, clientY: 195 };

    // Act
    source.onDragStart(start);
    target.onDragOver(end);
    target.onDrop(end);

    // Assert
    expect(start.dataTransfer.effectAllowed).toBe('move');
    expect(end.dataTransfer.dropEffect).toBe('move');
    expect(propose).toHaveBeenCalledExactlyOnceWith(event, {
        start: Date.parse(event.start) + 3_600_000,
        end: Date.parse(event.end) + 3_600_000,
    });
});

it.each([
    '',
    '{',
    'x'.repeat(3001),
    '{}',
    '{"id":"review","offset":null}',
    '{"id":"review","offset":-1}',
    '{"id":"review","offset":1500}',
    '{"id":"review","offset":0}',
])('ignores malformed or unchanged drops %#', (text) => {
    // Arrange
    const propose = vi.fn();
    const target = calendarDropProps([event], day, 480, 60, propose);
    const data = drag(120, text);

    // Act
    target.onDragOver(data);
    target.onDrop(data);

    // Assert
    expect(propose).not.toHaveBeenCalled();
    expect(data.dataTransfer.dropEffect).toBeUndefined();
});

it('blocks dragging read-only meetings and does not intercept unrelated drops', () => {
    // Arrange
    const start = drag(15);
    const prevent = vi.spyOn(start, 'preventDefault');
    const source = calendarDragProps(meeting, day, 60, true);
    const target = calendarDropProps([event], day, 480, 60);

    // Act
    source.onDragStart(start);
    target.onDragOver(start);
    target.onDrop(start);

    // Assert
    expect(source.draggable).toBe(false);
    expect(prevent).toHaveBeenCalledOnce();
});

it.each([
    ['ArrowUp', -15],
    ['ArrowDown', 15],
] as const)(
    'requires confirmation before saving a keyboard resize with %s',
    async (keyName, minutes) => {
        // Arrange
        const { snap, api } = await demo();
        const save = vi.spyOn(api, 'rescheduleMeeting');
        const item = snap.events.find((e) => e.title.startsWith('Interview:'))!;
        await render(h(Calendar, { snap }));

        // Act
        await key(element('.calendar-resize-handle'), keyName);
        const before = save.mock.calls.length;
        await click('Save new time');
        const next = await api.getSnapshot();

        // Assert
        expect(before).toBe(0);
        expect(save).toHaveBeenCalledOnce();
        expect(Date.parse(next.events.find((e) => e.id === item.id)!.end)).toBe(
            Date.parse(item.end) + minutes * 60_000,
        );
        expect(document.querySelector('dialog')).toBeNull();
    },
);

it.each(['en', 'ru'] as const)(
    'disables stale recurring changes and identifies conflicts in %s',
    async (lang) => {
        // Arrange
        await demo();
        const item = { ...event, isRecurring: true };
        const events = [
            { ...item, changeKey: 'changed' },
            { ...meeting, id: 'second', title: 'Conflict', start: event.start, end: event.end },
        ];
        const onClose = vi.fn();
        const span = { start: Date.parse(event.start), end: Date.parse(event.end) };

        // Act
        await render(h(ReschedulePreview, { event: item, span, events, lang, onClose }));
        const { disabled } = element<HTMLButtonElement>('.primary');
        await press('.row button', 1);

        // Assert
        expect(disabled).toBe(true);
        expect(element('[role=alert]').textContent).toContain(
            lang === 'en' ? 'changed' : 'изменилась',
        );
        expect(element('[role=status]').textContent).toContain('Conflict');
        expect(onClose).toHaveBeenCalledOnce();
    },
);

it.each([
    [false, false],
    [true, false],
    [true, true],
])('shows snapped minutes on resize (short: %s, cancel: %s)', async (short, cancel) => {
    // Arrange
    await demo();
    const propose = vi.fn();
    applyCalendarStyles();
    await render(h(ResizeHandle, { event, hourPx: 60, lang: 'ru', short, onProposal: propose }));
    const handle = element('button');
    Object.assign(handle, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() });
    const fire = async (type: string, clientY: number) => {
        await act(async () => {
            handle.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY, pointerId: 1 }));
        });
    };

    // Act
    await fire('pointerdown', 10);
    await fire('pointermove', 38);
    const delta = element('.resize-delta');
    const { fontSize, overflow } = getComputedStyle(handle);
    if (cancel) await fire('pointercancel', 38);
    await fire('pointerup', 38);

    // Assert
    expect(delta.textContent).toBe('+30');
    expect(fontSize).not.toBe('0px');
    expect(overflow).toBe('visible');
    expect(handle.textContent).toBe(short ? '' : '⋯');
    expect(propose).toHaveBeenCalledTimes(cancel ? 0 : 1);
    if (!cancel)
        expect(propose.mock.calls[0][1]).toEqual({
            start: Date.parse(event.start),
            end: Date.parse(event.end) + 1_800_000,
        });
});

it.each([
    [2, 1],
    [6, 0],
])('opens the meeting on a press of the handle that moved %i px', async (moved, opened) => {
    // Arrange
    await demo();
    const propose = vi.fn();
    const open = vi.fn();
    await render(
        h(ResizeHandle, {
            event,
            hourPx: 60,
            lang: 'ru',
            short: true,
            onProposal: propose,
            onOpen: open,
        }),
    );
    const handle = element('button');
    Object.assign(handle, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() });

    // Act
    await act(async () => {
        for (const [type, clientY] of [
            ['pointerdown', 10],
            ['pointerup', 10 + moved],
        ] as const)
            handle.dispatchEvent(new PointerEvent(type, { bubbles: true, clientY, pointerId: 1 }));
    });

    // Assert
    expect(open).toHaveBeenCalledTimes(opened);
    expect(propose).not.toHaveBeenCalled();
    expect(handle.className).toContain('short');
});

it.each([5, 10, 15])(
    'ends the weekly resize handle before the next meeting after %i minutes',
    async (minutes) => {
        // Arrange
        const { snap } = await demo();
        applyCalendarStyles();
        const boundary = new Date(2027, 0, 11, 10, minutes).toISOString();
        snap.events = [
            { ...event, end: boundary },
            { ...meeting, id: 'next', start: boundary },
        ];

        // Act
        await render(h(Calendar, { snap }));
        await press('.calendar-modes button', 1);
        const handle = element('.week-track .calendar-resize-handle');
        const next = element('.week-event', 1);

        // Assert
        expect(handle.style.top).toBe(next.style.top);
        expect(getComputedStyle(handle).transform).toBe('translateY(-100%)');
        expect(handle.style.maxHeight).toBe(`${(minutes * 54) / 60}px`);
    },
);

it.each(['ru', 'en'] as const)(
    'makes notifications conditional for a personal appointment in %s',
    async (lang) => {
        await demo();
        await render(
            h(ReschedulePreview, {
                event,
                events: [event],
                span: {
                    start: Date.parse(event.start) + 3_600_000,
                    end: Date.parse(event.end) + 3_600_000,
                },
                lang,
                onClose: vi.fn(),
            }),
        );
        expect(element('dialog .hint').textContent).toContain(
            lang === 'ru' ? 'Если есть участники' : 'If there are attendees',
        );
    },
);
