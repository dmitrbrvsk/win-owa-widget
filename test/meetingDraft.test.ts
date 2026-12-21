import { expect, it } from 'vitest';

import { emptyForm, formFromPrefill, recurrenceOf } from '../src/renderer/createFormState';
import { refreshEditor } from '../src/renderer/meetingExtrasEditor';
import { EMPTY_MEETING } from '../src/shared/meetingExtras';
import { allDayRange } from '../src/shared/meetingOptions';

const now = new Date(2027, 11, 31, 23, 55);

it('starts a late draft on the next morning with a matching all-day date', () => {
    const form = emptyForm(now);
    expect(form.slot).toMatchObject({ date: '2028-01-01', start: '09:00', end: '09:30' });
    expect(form.lastDate).toBe(form.slot.date);
    expect(recurrenceOf(form)).toEqual({ kind: 'none' });
});

it('round trips the exclusive end of an all-day event across leap day', () => {
    const start = new Date(2028, 1, 28);
    const end = new Date(2028, 2, 1);
    const form = formFromPrefill(
        {
            isAllDay: true,
            start: start.toISOString(),
            end: end.toISOString(),
            showAs: 'oof',
            isPrivate: true,
        },
        now,
    );
    expect(form).toMatchObject({
        lastDate: '2028-02-29',
        isAllDay: true,
        showAs: 'oof',
        isPrivate: true,
    });
    expect(allDayRange(form.slot.date, form.lastDate)).toEqual({ start, end });
});

it('deduplicates recipients by role while retaining the original spelling and order', () => {
    const form = formFromPrefill(
        {
            attendees: ['Sam@example.org', 'bob@example.org', 'sam@example.org'],
            optional: ['jo@example.org', 'JO@example.org'],
        },
        now,
    );
    expect(form.required).toEqual(['Sam@example.org', 'bob@example.org']);
    expect(form.optional).toEqual(['jo@example.org']);
});

it('uses only the selected recurrence limit and never turns an edit into a new series', () => {
    const weekly = { ...emptyForm(now), repeat: 'weekly' as const, count: 3, until: '2028-02-01' };
    expect(recurrenceOf(weekly)).toEqual({ kind: 'weekly', end: { kind: 'count', count: 3 } });
    expect(recurrenceOf({ ...weekly, endKind: 'until' })).toEqual({
        kind: 'weekly',
        end: { kind: 'until', date: '2028-02-01' },
    });
    expect(recurrenceOf({ ...weekly, editId: 'one' })).toEqual({ kind: 'none' });
});

const base = {
    ...EMPTY_MEETING,
    category: 'Design',
    tasks: [
        { id: 'a', text: 'Review', done: false },
        { id: 'b', text: 'Send', done: false },
    ],
};
const draft = {
    ...base,
    favorite: true,
    tasks: [
        { ...base.tasks[0], done: true },
        { ...base.tasks[1], text: 'Send tomorrow' },
        { id: 'c', text: 'Follow up', done: false },
    ],
};
const editor = { account: 'work', eventId: 'review', base, draft };

it.each([
    ['home', 'review'],
    ['work', 'another'],
])('discards unsaved edits after switching to %s / %s', (account, eventId) => {
    expect(refreshEditor(editor, account, eventId, EMPTY_MEETING)).toEqual({
        account,
        eventId,
        base: EMPTY_MEETING,
        draft: EMPTY_MEETING,
    });
});

it('merges updated labels by task ID without losing local edits, new tasks or checkmarks', () => {
    const updated = {
        ...base,
        category: 'Дизайн',
        important: true,
        tasks: [
            { id: 'b', text: 'Отправить', done: false },
            { id: 'a', text: 'Проверить', done: false },
        ],
    };
    const result = refreshEditor(editor, 'work', 'review', updated);
    expect(result.draft).toEqual({
        ...updated,
        favorite: true,
        tasks: [
            { id: 'a', text: 'Проверить', done: true },
            { id: 'b', text: 'Send tomorrow', done: false },
            { id: 'c', text: 'Follow up', done: false },
        ],
    });
    expect(result.base).toEqual(updated);
});
