import { afterEach, expect, it, vi } from 'vitest';

import { demoEvents } from '../src/main/demo';
import { dict, resolveLang } from '../src/shared/i18n';
import {
    meetingCancelText,
    meetingChangeText,
    meetingConfirmText,
    recurrenceText,
} from '../src/shared/meetingConfirm';
import { allDayWhen } from '../src/shared/meetingOptions';
import { type TrayPresentation } from '../src/shared/status';
import { tooltipFor } from '../src/shared/trayTooltip';
import { type EditMeetingInput } from '../src/shared/types';

afterEach(() => vi.unstubAllGlobals());

it.each([
    ['en-GB', 'en'],
    ['EN-US', 'en'],
    ['ru-RU', 'ru'],
    ['fr', 'ru'],
    [undefined, 'ru'],
] as const)('uses the system locale %s only in automatic mode', (language, expected) => {
    vi.stubGlobal('navigator', { language });
    expect(resolveLang('system')).toBe(expected);
    expect(resolveLang('ru')).toBe('ru');
    expect(resolveLang('en')).toBe('en');
});

it.each([
    [1, 'минуту'],
    [3, 'минуты'],
    [11, 'минут'],
    [12, 'минут'],
    [14, 'минут'],
    [21, 'минуту'],
    [24, 'минуты'],
    [25, 'минут'],
] as const)('declines %i minutes correctly', (n, word) => {
    expect(dict('ru').minutes(n)).toBe(`${n} ${word}`);
    expect(dict('en').minutes(n)).toBe(`${n} ${n === 1 ? 'minute' : 'minutes'}`);
});

const draft: EditMeetingInput = {
    id: 'event',
    title: 'Review',
    start: '2028-02-28T00:00:00Z',
    end: '2028-03-01T00:00:00Z',
    location: 'Room 1',
    body: 'Agenda',
    requiredAttendees: [],
    optionalAttendees: [],
    recurrence: { kind: 'none' },
};

it.each(['en', 'ru'] as const)('keeps the form, confirmations and tray in sync in %s', (lang) => {
    const t = dict(lang);
    const day = new Date(draft.start);
    const event = { ...demoEvents()[0], title: 'Review', start: draft.start };
    const show = (kind: TrayPresentation['kind'], overrides?: Partial<TrayPresentation>) =>
        tooltipFor({ kind, event, hasJoin: false, invites: 0, ...overrides }, t, lang);
    expect(show('overlap')).toBe(t.trayOverlap(2, t.minShort(0)));
    expect(show('overlap', { count: 4, minutes: 65 })).toBe(t.trayOverlap(4, t.hoursShort(1, 5)));
    expect(show('inMeeting')).toBe(t.trayDuring(event.title, t.minShort(0)));
    expect(show('inMeeting', { minutes: 60 })).toBe(t.trayDuring(event.title, t.hoursShort(1, 0)));
    expect(show('imminent')).toBe(t.trayNow(event.title));
    expect(show('imminent', { minutes: 2 })).toBe(t.trayIn(event.title, t.minShort(2)));
    expect(show('soon')).toBe(t.trayIn(event.title, t.minShort(0)));
    expect(show('idle')).toContain(event.title);
    expect(show('tomorrow')).not.toContain(event.title);
    expect(show('later')).toBe(t.trayLater(2));
    expect(show('later', { days: 5, invites: 1 })).toContain(t.trayLater(5));
    expect(show('nothing', { invites: 3 })).toContain(t.trayInvites(3));
    for (const kind of ['daily', 'weekdays', 'weekly', 'biweekly'] as const) {
        const recurrence = { kind, end: { kind: 'count' as const, count: 3 } };
        expect(recurrenceText({ ...draft, recurrence }, lang)).toContain(t.repeatName(kind, day));
    }
    expect(t.repeatName('none', day)).not.toBe(t.repeatName('daily', day));
    expect(t.quickDuration(60)).toBe(t.hoursShort(1, 0));
    expect(t.quickDuration(45)).toBe(t.minShort(45));
    expect(t.conflictTitle(1)).not.toBe(t.conflictTitle(2));
    expect(t.reminderTitle(0)).not.toContain('0');
    expect(t.reminderTitle(12)).toContain('12');
});

it.each(['en', 'ru'] as const)('keeps dynamic labels identifiable in %s', (lang) => {
    const t = dict(lang);
    const label = 'Team 317';
    const labels = [
        t.groupDeleteConfirm(label),
        t.groupSaved(label),
        t.inMinutes(label),
        t.goingOn(label),
        t.syncedAgo(label),
        t.serverWillUse(label),
        t.lengthIs(label),
        t.peopleBadAddress(label),
        t.peopleRemove(label),
        t.availRemove(label),
        t.availInvalid(label),
        t.availSomeTentative(label),
        t.availSomeUnknown(label),
        t.statsTotalHint(label),
        t.statsShareHint(label),
    ];
    for (const text of labels) expect(text).toContain(label);
    for (const n of [1, 17]) {
        const counts = [
            t.calendarDayCount(n),
            t.groupMembers(n),
            t.meetingPageRange(1, 2, n),
            t.meetingPageNumber(1, n),
            t.showAll(n),
            t.reminderMany(n),
            t.reminderBefore(n),
            t.everyMin(n),
            t.welcomeStep(1, n),
            t.searchFound(n),
            t.searchLimited(n),
            t.quickDurationTitle(n),
            t.peopleTooMany(n),
            t.duplicateBodyTruncated(n),
            t.editDoneInvited(n),
            t.conflictMore(n),
            t.replyCount(0, n),
            t.notesDeleted(n),
            t.createdInvited(n),
            t.availTooMany(n),
            t.availMinutes(n),
            t.availAndMore(n),
            t.statsAllDayHint(n),
            t.statsMeetingsN(n),
            t.statsDaysN(n),
        ];
        for (const text of counts) expect(text).toContain(String(n));
        expect(t.statsPercent(n)).toBe(`${n}%`);
    }
});

const addresses = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${prefix}${i}@example.org`);

it.each(['en', 'ru'] as const)(
    'distinguishes calendar-only changes from outgoing mail in %s',
    (lang) => {
        const ru = lang === 'ru';
        const personal = meetingConfirmText(draft, lang);
        expect(personal.buttons).toEqual(ru ? ['Отмена', 'Сохранить'] : ['Cancel', 'Save']);
        const changed = meetingChangeText(draft, { ...draft, location: '' }, ['location'], lang);
        expect(changed.detail).toContain(ru ? '(пусто)' : '(empty)');
        expect(changed.detail).toContain(ru ? 'Участников нет' : 'no attendees');
        for (const n of [0, 1, 11, 21]) {
            const invite = {
                ...draft,
                optionalAttendees: addresses('guest', n),
                isPrivate: true,
                showAs: 'oof' as const,
                isAllDay: true,
            };
            const confirmation = meetingConfirmText(invite, lang, 'UTC');
            expect(confirmation.detail).toContain(ru ? 'Весь день' : 'All day');
            expect(confirmation.detail).toContain(ru ? 'Личное событие' : 'Private event');
            if (n) {
                expect(confirmation.message).toContain(String(n));
                expect(confirmation.detail).toContain(ru ? '(необязательный)' : '(optional)');
                expect(confirmation.buttons[1]).toBe(ru ? 'Отправить' : 'Send');
            }
            const cancel = meetingCancelText({ ...draft, location: n ? 'Room 1' : '' }, n, lang);
            expect(cancel.buttons).toEqual(
                ru ? ['Не отменять', 'Отменить встречу'] : ['Keep it', 'Cancel the meeting'],
            );
            expect(cancel.detail.includes('Room 1')).toBe(n > 0);
            if (n) expect(cancel.detail).toContain(String(n));
        }
    },
);

it.each(['en', 'ru'] as const)(
    'shows both sides of long recipient changes and privacy switches in %s',
    (lang) => {
        const before = {
            ...draft,
            requiredAttendees: addresses('old', 17),
            title: '',
            location: '',
        };
        const after = {
            ...draft,
            optionalAttendees: addresses('new', 18),
            isAllDay: true,
            isPrivate: true,
            showAs: 'oof' as const,
        };
        const fields = ['title', 'start', 'location', 'body', 'isPrivate', 'showAs', 'isAllDay'];
        const forward = meetingChangeText(before, after, fields, lang, 'UTC');
        const reverse = meetingChangeText(after, before, fields, lang, 'UTC');
        for (const view of [forward, reverse]) {
            expect(view.detail).toContain('old14@example.org');
            expect(view.detail).toContain('new14@example.org');
            expect(view.detail).not.toContain('new15@example.org');
            expect(view.detail).toContain(lang === 'ru' ? 'и ещё 3' : 'and 3 more');
            expect(view.detail).toContain(lang === 'ru' ? 'и ещё 2' : 'and 2 more');
            expect(view.detail).toContain(allDayWhen(draft.start, draft.end, lang, 'UTC'));
        }
        expect(forward.detail).toContain(
            lang === 'ru' ? 'Личное в Exchange: да' : 'Private in Exchange: yes',
        );
        expect(reverse.detail).toContain(
            lang === 'ru' ? 'Личное в Exchange: нет' : 'Private in Exchange: no',
        );
        expect(allDayWhen(draft.start, '2028-02-29T00:00:00Z', lang, 'UTC')).not.toContain(' – ');
    },
);

it.each([
    [1, 'повторение'],
    [2, 'повторения'],
    [11, 'повторений'],
    [14, 'повторений'],
    [24, 'повторения'],
] as const)('renders count-based recurrence %i', (count, word) => {
    const event = {
        ...draft,
        recurrence: { kind: 'weekly', end: { kind: 'count', count } },
    } as const;
    expect(recurrenceText(event, 'ru')).toContain(`${count} ${word}`);
    expect(recurrenceText(event, 'en')).toContain(`${count} ${count === 1 ? 'time' : 'times'}`);
});
