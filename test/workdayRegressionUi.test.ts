// @vitest-environment jsdom

import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { CommandPalette } from '../src/renderer/command-palette';
import { Popup } from '../src/renderer/popup';
import { Vacation } from '../src/renderer/vacation';
import { DEFAULT_PREFERENCES } from '../src/shared/meeting-extras';
import { meetingSuggestions, meetingWindow } from '../src/shared/meeting-suggestions';
import { parseMeetingText } from '../src/shared/meeting-text';
import { focusSlot } from '../src/shared/productivity';
import {
    type AvailabilityResult,
    type CalendarEvent,
    type CreateMeetingResult,
    type Snapshot,
} from '../src/shared/types';
import { returnSlot } from '../src/shared/vacation';

import { demo, element, press, tick } from './demoScreen';
import { click, key, meeting, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

const instant = (d: number, hour: number, minute = 0) =>
    new Date(2027, 0, d, hour, minute).toISOString();
const hours = { startHour: 9, endHour: 17 };
const event = (id: string, start: string, end: string): CalendarEvent => ({
    ...meeting,
    id,
    start,
    end,
    changeKey: 'v1',
});
const palette = (snap: Snapshot) =>
    render(
        h(CommandPalette, {
            snap,
            now: new Date(),
            onClose: vi.fn(),
            onError: vi.fn(),
            onEvent: vi.fn(),
        }),
    );
async function phrase(value: string) {
    const input = element<HTMLInputElement>('.command-palette input');
    await typeText(input, value);
    await key(input, 'Enter');
}

it('a hidden secondary calendar must not supply a guest to primary free/busy', async () => {
    const { api, snap } = await demo();
    const item = {
        ...meeting,
        accountId: 'private',
        organizer: 'Morgan',
        organizerEmail: 'morgan@private.example.org',
    };
    vi.spyOn(api, 'resolvePeople').mockResolvedValue([]);
    const lookup = vi.spyOn(api, 'getAvailability').mockRejectedValue(new Error('offline'));
    await palette({
        ...snap,
        primaryAccountId: 'work',
        selectedAccountId: 'work',
        accounts: [
            { id: 'work', label: 'Work', visible: true, phase: 'ok', color: '#1a73e8' },
            { id: 'private', label: 'Private', visible: false, phase: 'ok', color: '#188038' },
        ],
        events: [item],
    });
    await phrase('Review with Morgan tomorrow at 15:00');
    expect(lookup).not.toHaveBeenCalled();
});
it('switching the mailbox must not replay a parsed name in a new directory', async () => {
    const { api, snap } = await demo();
    const view = (id: string) =>
        palette({
            ...snap,
            events: [],
            primaryAccountId: id,
            selectedAccountId: id,
            participantGroups: { account: id, groups: [] },
        });
    const lookup = vi.spyOn(api, 'resolvePeople').mockResolvedValue([]);
    await view('one');
    await phrase('Review with Morgan tomorrow at 15:00');
    expect(lookup).toHaveBeenCalledWith('Morgan', 'one');
    await view('two');
    expect(lookup).not.toHaveBeenCalledWith('Morgan', 'two');
});
it('clears the query if the same account id is assigned to a new owner', async () => {
    const { api, snap } = await demo();
    const lookup = vi.spyOn(api, 'resolvePeople').mockResolvedValue([]);
    const view = (ownerRevision: number) =>
        palette({
            ...snap,
            primaryAccountId: 'work',
            events: [],
            accounts: [
                {
                    id: 'work',
                    label: 'Work',
                    visible: true,
                    phase: 'ok',
                    color: '#1a73e8',
                    ownerRevision,
                },
            ],
        });
    await view(1);
    await phrase('Review with Morgan tomorrow at 15:00');
    await view(2);
    expect(element<HTMLInputElement>('.command-palette input').value).toBe('');
    expect(lookup).toHaveBeenCalledOnce();
});
it('a newly busy slot must stop showing as free while the new query is pending', async () => {
    const { api, snap } = await demo();
    vi.spyOn(api, 'getAvailability')
        .mockImplementationOnce(async (request) => ({
            ...request,
            slotMinutes: 30,
            self: { email: 'me@example.org', digits: '0'.repeat(48) },
            people: [{ email: 'dev@example.org', digits: '0'.repeat(48) }],
        }))
        .mockImplementationOnce(() => Promise.withResolvers<AvailabilityResult>().promise);
    await palette({ ...snap, primaryAccountId: 'work', events: [] });
    await phrase('Review with dev@example.org tomorrow at 15:00');
    expect(element('.workday-form .hint').textContent).toBe('Available');
    await palette({
        ...snap,
        primaryAccountId: 'work',
        events: [event('new', instant(12, 15), instant(12, 16))],
    });
    expect(element('.workday-form .hint').textContent).toContain('Conflict');
    expect(document.querySelector('.workday-form button')).toBeNull();
});
it.each([11, 15])(
    'stops a batch when the next meeting changes during confirmation (day %i)',
    async (day) => {
        const { api, snap } = await demo();
        const first = event('a', instant(11, 10), instant(11, 11));
        const second = event('b', instant(11, 12), instant(11, 13));
        const view = (b: CalendarEvent) =>
            render(
                h(Vacation, {
                    snap: { ...snap, primaryAccountId: 'work', events: [first, b] },
                    ru: false,
                    now: new Date(),
                }),
            );
        const { promise: pending, resolve } = Promise.withResolvers<CreateMeetingResult>();
        const reply = vi
            .spyOn(api, 'replyToMeeting')
            .mockImplementationOnce(() => pending)
            .mockResolvedValue({ status: 'cancelled' });
        await view(second);
        await click('Vacation planner');
        await press('dialog input[type=checkbox]', 0);
        await press('dialog input[type=checkbox]', 1);
        await press('dialog button.danger');
        expect(reply).toHaveBeenCalledTimes(1);
        await view({ ...second, changeKey: 'v2', start: instant(day, 12), end: instant(day, 13) });
        expect(document.querySelectorAll('dialog input[type=checkbox]:checked')).toHaveLength(1);
        await act(async () => {
            resolve({ status: 'replied', invited: 1 });
        });
        expect(reply.mock.calls.map(([r]) => r.eventId)).toEqual(['a']);
    },
);
it('changing the last vacation day must not silently discard the entered data', async () => {
    const { snap } = await demo();
    await render(h(Vacation, { snap: { ...snap, events: [] }, ru: false, now: new Date() }));
    await click('Vacation planner');
    const data = () => [
        element<HTMLInputElement>('dialog input:not([type=date])', 0),
        element<HTMLTextAreaElement>('dialog textarea'),
        element<HTMLInputElement>('dialog input:not([type=date])', 1),
    ];
    await typeText(element('dialog input[type=date]', 1), '2027-01-12');
    expect(data()[1].value).toContain('2027-01-12');
    const original = ['Morgan', 'My own message', 'qa@example.org'];
    await typeText(data()[0], original[0]);
    await typeText(data()[1], original[1]);
    await typeText(data()[2], original[2]);
    await typeText(element('dialog input[type=date]', 1), '');
    expect(document.querySelector('dialog textarea')).toBeNull();
    await typeText(element('dialog input[type=date]', 1), '2027-01-13');
    expect(data().map((f) => f.value)).toEqual(original);
});
it('do not propose a return hour on a full-day event with unknown availability', async () => {
    await demo();
    const day = new Date(2027, 0, 12);
    const allDay = {
        ...event('oof', instant(12, 0), instant(13, 0)),
        isAllDay: true,
        showAs: undefined,
    };
    expect(focusSlot([allDay], day, hours, new Date(), 60)).toBeUndefined();
    expect(returnSlot([allDay], day, hours, () => true)).toBeUndefined();
});
it('do not advertise free Focus Time for unknown all-day availability', async () => {
    const { snap } = await demo();
    const parsed = parseMeetingText('забронируй мне час завтра утром', new Date(), true)!;
    const events = [
        { ...event('oof', instant(12, 0), instant(13, 0)), isAllDay: true, showAs: undefined },
    ];
    expect(focusSlot(events, parsed.day, hours, new Date(), 60)).toBeUndefined();
    const result = meetingSuggestions({
        parsed,
        request: meetingWindow(parsed.day, []),
        snap: { ...snap, events },
        now: new Date(),
    });
    expect(result.alternatives).toEqual([]);
});
it.each(['note', 'letter'])(
    'entering a slash in a colleague %s must not discard the editor',
    async (field) => {
        const { snap } = await demo();
        await render(
            h(Popup, {
                snap: {
                    ...snap,
                    extraPreferences: {
                        ...DEFAULT_PREFERENCES,
                        colleagues: [{ name: 'Sam', email: 'sam@example.org' }],
                    },
                },
            }),
        );
        await click('Favorite colleagues');
        await tick(450);
        await click('Sam');
        if (field === 'letter') await click('Write');
        const selector = `dialog textarea[maxlength="${field === 'note' ? 2000 : 20_000}"]`;
        const area = element<HTMLTextAreaElement>(selector);
        await typeText(area, 'https:');
        await key(area, '/');
        expect(document.querySelector<HTMLTextAreaElement>(selector)?.value).toBe('https:');
        await act(async () => {
            area.dispatchEvent(
                new KeyboardEvent('keydown', {
                    code: 'KeyF',
                    key: 'f',
                    ctrlKey: true,
                    bubbles: true,
                    cancelable: true,
                }),
            );
        });
        expect(document.querySelector<HTMLTextAreaElement>(selector)?.value).toBe('https:');
    },
);

it('a named mailbox in the same account can still be resolved', async () => {
    const { api, snap } = await demo();
    vi.spyOn(api, 'resolvePeople').mockResolvedValue([{ email: 'sam@example.org', name: 'Sam' }]);
    const lookup = vi.spyOn(api, 'getAvailability').mockRejectedValue(new Error('offline'));
    await palette({ ...snap, primaryAccountId: 'work', selectedAccountId: 'work', events: [] });
    await phrase('Review with Sam tomorrow at 15:00');
    expect(lookup).toHaveBeenCalledWith(
        expect.objectContaining({ emails: ['sam@example.org'] }),
        'work',
    );
});

it('cancelling the first confirmation stops a batch', async () => {
    const { api, snap } = await demo();
    const events = [
        event('a', instant(11, 10), instant(11, 11)),
        event('b', instant(11, 12), instant(11, 13)),
    ];
    const reply = vi.spyOn(api, 'replyToMeeting').mockResolvedValue({ status: 'cancelled' });
    await render(
        h(Vacation, {
            snap: { ...snap, primaryAccountId: 'work', events },
            ru: false,
            now: new Date(),
        }),
    );
    await click('Vacation planner');
    await press('dialog input[type=checkbox]', 0);
    await press('dialog input[type=checkbox]', 1);
    await press('dialog button.danger');
    expect(reply.mock.calls.map(([r]) => r.eventId)).toEqual(['a']);
});

it('a free all-day reminder does not block the return hour', async () => {
    await demo();
    const day = new Date(2027, 0, 12);
    const allDay = {
        ...event('reminder', instant(12, 0), instant(13, 0)),
        isAllDay: true,
        showAs: 'free' as const,
    };
    expect(returnSlot([allDay], day, hours, () => true)?.start).toBe(instant(12, 9));
});
