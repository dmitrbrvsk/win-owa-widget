// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { CommandPalette } from '../src/renderer/command-palette';
import { meetingSuggestions, meetingWindow } from '../src/shared/meeting-suggestions';
import { parseMeetingText } from '../src/shared/meeting-text';

import { choose, demo, element, press } from './demoScreen';
import { click, key, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
async function setup(
    query = 'lang=en',
    groups: Array<{ id: string; name: string; emails: string[] }> = [],
) {
    const { api, snap } = await demo(query);
    const props = {
        snap: { ...snap, events: [], participantGroups: { ...snap.participantGroups, groups } },
        now: new Date(),
        onClose: vi.fn(),
        onError: vi.fn(),
        onEvent: vi.fn(),
    };
    const draft = vi.spyOn(api, 'openCreateMeeting').mockResolvedValue(undefined);
    await render(h(CommandPalette, props));
    const input = element<HTMLInputElement>('.command-palette input');
    return { api, draft, input, props };
}
it('requires a choice for ambiguous names before preparing a draft', async () => {
    const { api, draft, input, props } = await setup();
    const names = vi.spyOn(api, 'resolvePeople').mockResolvedValue([
        { name: 'Jo A', email: 'a@example.org' },
        { name: 'Jo B', email: 'b@example.org' },
    ]);
    const search = vi.spyOn(api, 'getAvailability').mockRejectedValue(new Error('offline'));
    await typeText(input, 'Review with Jo tomorrow at 15:00 for 45 minutes');
    expect(names).not.toHaveBeenCalled();
    await key(input, 'Enter');
    expect(search).not.toHaveBeenCalled();
    await choose('select', 'b@example.org');
    expect(document.body.textContent).toContain('Availability unknown');
    expect(draft).not.toHaveBeenCalled();
    await press('.workday-form button');
    expect(draft).toHaveBeenCalledWith({
        title: 'Review',
        attendees: ['b@example.org'],
        start: new Date(2027, 0, 12, 15).toISOString(),
        end: new Date(2027, 0, 12, 15, 45).toISOString(),
    });
    expect(props.onClose).toHaveBeenCalled();
});
it('opens an afternoon draft with the requested duration after a comma following PM', async () => {
    const { input, draft } = await setup();
    await typeText(input, 'Review tomorrow at 3:00 PM, for 45 minutes');
    await key(input, 'Enter');
    await press('.workday-form button');
    expect(draft).toHaveBeenCalledWith({
        title: 'Review',
        attendees: [],
        start: new Date(2027, 0, 12, 15).toISOString(),
        end: new Date(2027, 0, 12, 15, 45).toISOString(),
    });
});
it('offers a local slot, handles incorrect time, parses weekday repetition', async () => {
    const { input, draft } = await setup();
    await typeText(input, 'Tomorrow at 28:00');
    await click('Create from text…');
    expect(document.body.textContent).toContain('Invalid time');
    await typeText(input, 'забронируй мне час завтра утром');
    await key(input, 'Enter');
    expect(document.body.textContent).toContain('Focus Time');
    await typeText(input, 'обед каждый будний день в 13:00');
    await key(input, 'Enter');
    await press('.workday-form button');
    expect(draft).toHaveBeenCalledWith(
        expect.objectContaining({ repeat: 'weekdays', title: 'обед' }),
    );
});
it('checks every touched guest slot and fails closed on incomplete results', async () => {
    const { props } = await setup();
    const now = new Date();
    const parsed = parseMeetingText('tomorrow at 15:15 for 30 min', now, false)!;
    const request = meetingWindow(parsed.day, ['a@example.org']);
    const person = { email: request.emails[0], digits: '0'.repeat(48) };
    const result = {
        ...request,
        slotMinutes: 30,
        self: { ...person, email: 'me@example.org' },
        people: [person],
    };
    const data = { snap: props.snap, now, parsed, request, result };
    expect(meetingSuggestions(data).status).toBe('free');
    person.digits = `${'0'.repeat(31)}2${'0'.repeat(16)}`;
    expect(meetingSuggestions(data).status).toBe('busy');
    expect(meetingSuggestions(data).alternatives.length).toBeGreaterThan(0);
    person.digits = '';
    expect(meetingSuggestions(data)).toEqual({ status: 'unknown', alternatives: [] });
    expect(meetingSuggestions({ ...data, result: { ...result, slotMinutes: 60 } }).status).toBe(
        'unknown',
    );
});
it('resolves Russian surnames, requires a valid selection and catches an expired start', async () => {
    const { api, draft, input } = await setup('lang=ru');
    const names = vi
        .spyOn(api, 'resolvePeople')
        .mockResolvedValueOnce([])
        .mockResolvedValue([{ name: 'Иванов', email: 'ivanov@example.org' }]);
    vi.spyOn(api, 'getAvailability').mockImplementation(async (request) => {
        const person = { email: request.emails[0], digits: '2'.repeat(48) };
        return {
            ...request,
            slotMinutes: 30,
            self: { ...person, email: 'me@example.org' },
            people: [person],
        };
    });
    await typeText(input, 'встреча с Ивановым через 20 минут');
    await click('Создать из текста…');
    expect(names.mock.calls.map(([q]) => q)).toEqual(['Ивановым', 'Иванов']);
    expect(document.body.textContent).toContain('Есть пересечение');
    await choose('select', '');
    expect(document.querySelector('.workday-form button')).toBeNull();
    await choose('select', 'ivanov@example.org');
    vi.setSystemTime(new Date(2027, 0, 11, 9, 24));
    await press('.workday-form button');
    expect(document.body.textContent).toContain('Время прошло');
    expect(draft).not.toHaveBeenCalled();
});
it.each([true, false])(
    'handles missing directory entries and does not invent a free slot, ru=%s',
    async (ru) => {
        const { api, input, draft } = await setup(ru ? 'lang=ru' : 'lang=en');
        const directory = vi
            .spyOn(api, 'resolvePeople')
            .mockResolvedValueOnce([])
            .mockRejectedValue(new Error('directory unreachable'));
        vi.spyOn(api, 'getAvailability').mockRejectedValue(new Error('offline'));
        await typeText(input, 'review with Sam tomorrow');
        await key(input, 'Enter');
        expect(document.body.textContent).toContain(ru ? 'Не найден' : 'Not found');
        await typeText(input, 'review with Alex tomorrow');
        await key(input, 'Enter');
        expect(document.body.textContent).toContain('directory unreachable');
        await typeText(input, 'review with alex@example.org tomorrow');
        await key(input, 'Enter');
        expect(document.body.textContent).toContain(
            ru ? 'Нет проверенных вариантов' : 'No verified slots',
        );
        expect(directory).toHaveBeenCalledTimes(2);
        expect(draft).not.toHaveBeenCalled();
        await typeText(input, 'обед каждый будний день в 13:00');
        await key(input, 'Enter');
        draft.mockRejectedValueOnce(new Error('draft unavailable'));
        await press('.workday-form button');
        expect(document.body.textContent).toContain('draft unavailable');
        await press('.workday-form button');
        expect(draft).toHaveBeenCalledTimes(2);
    },
);
it.each([true, false])(
    'combines a saved group with a guest and checks the participant limit, ru=%s',
    async (ru) => {
        const emails = Array.from({ length: 20 }, (_, i) => `person${i}@example.org`);
        const { api, input, draft } = await setup(ru ? 'lang=ru' : 'lang=en', [
            { id: 'dev', name: 'Моя команда', emails },
        ]);
        const availability = vi.spyOn(api, 'getAvailability');
        await typeText(input, 'завтра в 15:00 встреча с моей командой и extra@example.org');
        await key(input, 'Enter');
        expect(document.body.textContent).toContain(ru ? 'Не более 20' : 'Up to 20');
        expect(availability).not.toHaveBeenCalled();
        expect(draft).not.toHaveBeenCalled();
    },
);

it.each([
    ['ru', 'Завтра, в 15:00 планёрка', 'планёрка', 12, 30],
    ['en', 'Review at 15:00 tomorrow.', 'Review', 12, 30],
    ['ru', 'Встреча в пятницу в 15:00 на 45 минут.', 'Встреча', 15, 45],
    ['en', 'Review tomorrow at 15:00 for 45 minutes.', 'Review', 12, 45],
] as const)(
    'opens the requested draft for %s text "%s"',
    async (lang, text, title, day, minute) => {
        const { input, draft } = await setup(`lang=${lang}`);
        await typeText(input, text);
        await key(input, 'Enter');
        await press('.workday-form button');
        expect(draft).toHaveBeenCalledWith({
            title,
            attendees: [],
            start: new Date(2027, 0, day, 15).toISOString(),
            end: new Date(2027, 0, day, 15, minute).toISOString(),
        });
    },
);
