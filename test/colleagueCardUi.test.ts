// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { FavoriteColleagues } from '../src/renderer/favorite-colleagues';
import { colleagueSlot, together } from '../src/shared/colleague-card';
import { DEFAULT_PREFERENCES, EMPTY_MEETING } from '../src/shared/meeting-extras';

import { demo, element, press, tick } from './demoScreen';
import { click, meeting, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
const person = { email: 'dev@example.org', name: 'Jo', room: 'https://example.org/call' };
const available = { email: person.email, digits: '0'.repeat(48) };
function free() {
    return {
        start: new Date(2027, 0, 11).toISOString(),
        end: new Date(2027, 0, 12).toISOString(),
        slotMinutes: 30,
        self: { ...available, email: 'me@example.org' },
        people: [available],
    };
}
it.each([true, false])(
    'opens the favorite, edits private notes and finds shared meetings (ru=%s)',
    async (ru) => {
        const { api, snap } = await demo(ru ? 'lang=ru' : 'lang=en');
        const event = { ...meeting, accountId: undefined, organizerEmail: person.email };
        const view = {
            ...snap,
            events: [event, { ...event, id: 'second', organizerEmail: undefined }],
            extraPreferences: { ...DEFAULT_PREFERENCES, colleagues: [person] },
        };
        vi.spyOn(api, 'getAvailability').mockResolvedValue(free());
        vi.spyOn(api, 'getMeetingExtras').mockResolvedValue({
            ...EMPTY_MEETING,
            tasks: [{ text: 'Prepare review', id: '1', done: false }],
        });
        vi.spyOn(api, 'getAttendeesForSearch').mockResolvedValue([]);
        const note = vi.spyOn(api, 'colleagueNote');
        const edit = vi.spyOn(api, 'openCreateMeeting').mockResolvedValue(undefined);
        const write = vi
            .spyOn(api, 'queueLetter')
            .mockResolvedValue({ id: 'i', subject: 'a', to: [], status: 'waiting', due: 1 });
        const call = vi.spyOn(api, 'openColleagueRoom').mockResolvedValue(undefined);
        const calendar = vi.spyOn(api, 'openCalendar').mockResolvedValue(undefined);
        await render(h(FavoriteColleagues, { snap: view }));
        await click(ru ? 'Избранные коллеги' : 'Favorite colleagues');
        await tick(450);
        await click('Jo');
        expect(document.body.textContent).toContain('Product Manager');
        await typeText(element('dialog textarea[maxlength="2000"]'), 'My private note');
        await click(ru ? 'Сохранить заметку' : 'Save note');
        expect(note).toHaveBeenLastCalledWith(snap.participantGroups.account, person.email, {
            note: 'My private note',
            base: '',
        });
        await click(ru ? 'Назначить встречу' : 'Schedule meeting');
        expect(edit.mock.calls[0][0]?.attendees).toEqual([person.email]);
        await press('dialog .schedule-line button', 3);
        expect(call).toHaveBeenCalledWith(
            snap.participantGroups.account,
            person.email,
            person.room,
        );
        await click(ru ? 'Написать' : 'Write');
        await typeText(element('dialog input'), 'Review');
        await typeText(element('dialog textarea[maxlength="20000"]'), 'Hello');
        await click(ru ? 'Отправить…' : 'Send…');
        expect(write.mock.calls[0][1].body).toBe('Hello');
        await click(ru ? 'Общие встречи и задачи' : 'Shared meetings and tasks');
        expect(document.body.textContent).toContain('Prepare review');
        await press('dialog .schedule-block:last-child div button');
        expect(calendar).toHaveBeenCalledWith({ eventId: event.id });
        await click('Закрыть / Close');
        expect(document.querySelector('dialog')).toBeNull();
    },
);
it('writes to a colleague in the mail window when mail is on', async () => {
    const { api, snap } = await demo('lang=en&mail=1');
    const open = vi.spyOn(api, 'openMail').mockResolvedValue();
    await render(
        h(FavoriteColleagues, {
            snap: {
                ...snap,
                extraPreferences: { ...DEFAULT_PREFERENCES, colleagues: [person] },
            },
        }),
    );
    await click('Favorite colleagues');
    await tick(450);
    await click('Jo');

    await click('Write');

    expect(open).toHaveBeenCalledExactlyOnceWith({
        accountId: snap.primaryAccountId,
        compose: { to: [person.email], cc: [], subject: '' },
    });
});

it('does not infer an opening for stale accounts and matches a full email only', async () => {
    const { snap } = await demo();
    expect(colleagueSlot({ ...snap, events: [] }, person.email, free(), new Date())).toBeDefined();
    expect(
        colleagueSlot(
            { ...snap, demo: false, accounts: [], sync: { phase: 'error' } },
            person.email,
            free(),
            new Date(),
        ),
    ).toBeUndefined();
    const check = vi
        .fn()
        .mockResolvedValueOnce([`x${person.email}`])
        .mockResolvedValueOnce([person.email.toUpperCase()])
        .mockRejectedValue(new Error('offline'));
    const rows = [meeting, { ...meeting, id: 'second' }, { ...meeting, id: 'last' }];
    const found = await together(rows, person.email, check, () => true);
    expect(found).toMatchObject({ matches: [rows[1]], failed: 1, checked: 3 });
    expect((await together(rows, person.email, check, () => false)).checked).toBe(0);
});
it.each([true, false])(
    'keeps unsent text and unsaved notes when operations fail, ru=%s',
    async (ru) => {
        const { api, snap } = await demo(ru ? 'lang=ru' : 'lang=en');
        const view = {
            ...snap,
            events: [{ ...meeting, accountId: undefined, organizerEmail: person.email }],
            extraPreferences: { ...DEFAULT_PREFERENCES, colleagues: [person] },
        };
        vi.spyOn(api, 'getAvailability').mockRejectedValue(new Error('offline'));
        vi.spyOn(api, 'colleagueProfile').mockRejectedValue(new Error('offline'));
        vi.spyOn(api, 'colleagueNote')
            .mockResolvedValueOnce('initial')
            .mockRejectedValue(new Error('note changed'));
        vi.spyOn(api, 'getMeetingExtras').mockRejectedValue(new Error('offline'));
        vi.spyOn(api, 'openCreateMeeting').mockRejectedValue(new Error('draft error'));
        vi.spyOn(api, 'openColleagueRoom').mockRejectedValue(new Error('room error'));
        vi.spyOn(api, 'queueLetter').mockRejectedValue(new Error('send error'));
        const discard = vi
            .spyOn(window, 'confirm')
            .mockReturnValueOnce(false)
            .mockReturnValueOnce(true);
        await render(h(FavoriteColleagues, { snap: view }));
        await click(ru ? 'Избранные коллеги' : 'Favorite colleagues');
        await tick(450);
        await click('Jo');
        expect(document.body.textContent).toContain(
            ru ? 'Часть данных' : 'Directory details incomplete',
        );
        expect(document.body.textContent).toContain(
            ru ? 'Нет подтверждённого' : 'No verified time',
        );
        await click(ru ? 'Назначить встречу' : 'Schedule meeting');
        expect(document.body.textContent).toContain('draft error');
        await press('dialog .schedule-line button', 3);
        expect(document.body.textContent).toContain('room error');
        await click(ru ? 'Общие встречи и задачи' : 'Shared meetings and tasks');
        expect(document.body.textContent).toContain(ru ? 'Ошибок 1' : 'Errors 1');
        const note = element<HTMLTextAreaElement>('dialog textarea[maxlength="2000"]');
        await typeText(note, 'new note');
        await click(ru ? 'Сохранить заметку' : 'Save note');
        expect(document.body.textContent).toContain('note changed');
        await click(ru ? 'Написать' : 'Write');
        await typeText(element('dialog input'), 'Subject');
        const body = element<HTMLTextAreaElement>('dialog textarea[maxlength="20000"]');
        await typeText(body, 'Please review');
        await click(ru ? 'Отправить…' : 'Send…');
        expect(document.body.textContent).toContain('send error');
        await click('Закрыть / Close');
        expect(document.querySelector('dialog')).not.toBeNull();
        expect(note.value).toBe('new note');
        expect(body.value).toBe('Please review');
        await click('Закрыть / Close');
        expect(discard).toHaveBeenCalledTimes(2);
        expect(document.querySelector('dialog')).toBeNull();
    },
);
