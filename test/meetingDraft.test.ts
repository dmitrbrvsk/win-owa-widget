import { expect, it } from 'vitest';

import { emptyForm, formFromPrefill, recurrenceOf } from '../src/renderer/create-form-state';
import { refreshEditor } from '../src/renderer/meeting-extras-editor';
import { EMPTY_MEETING } from '../src/shared/meeting-extras';
import { allDayRange } from '../src/shared/meeting-options';

const now = new Date(2027, 11, 31, 23, 55);

it('starts a late draft on the next workday with a matching all-day date', () => {
    // Arrange
    const lateNight = new Date(now);
    // Act
    const form = emptyForm(lateNight);
    // Assert
    expect(form.slot).toMatchObject({ date: '2028-01-03', start: '09:00', end: '09:30' });
    expect(form.lastDate).toBe(form.slot.date);
    const draft = formFromPrefill({ title: 'Quick meeting' }, now, {
        workdayStartHour: 10,
        workdayEndHour: 19,
    });
    expect(draft.lastDate).toBe('2028-01-03');
    expect(draft.slot.start).toBe('10:00');
    expect(recurrenceOf(form)).toEqual({ kind: 'none' });
});

it('round trips the exclusive end of an all-day event across leap day', () => {
    // Arrange
    const start = new Date(2028, 1, 28);
    const end = new Date(2028, 2, 1);
    // Act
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
    // Assert
    expect(form).toMatchObject({
        lastDate: '2028-02-29',
        isAllDay: true,
        showAs: 'oof',
        isPrivate: true,
    });
    expect(allDayRange(form.slot.date, form.lastDate)).toEqual({ start, end });
});

it('deduplicates recipients by role while retaining the original spelling and order', () => {
    // Arrange
    const source = {
        attendees: ['Sam@example.org', 'bob@example.org', 'sam@example.org'],
        optional: ['jo@example.org', 'JO@example.org'],
    };
    // Act
    const form = formFromPrefill(source, now);
    // Assert
    expect(form.required).toEqual(['Sam@example.org', 'bob@example.org']);
    expect(form.optional).toEqual(['jo@example.org']);
});

it('uses only the selected recurrence limit and never turns an edit into a new series', () => {
    // Arrange
    const weekly = { ...emptyForm(now), repeat: 'weekly' as const, count: 3, until: '2028-02-01' };
    // Act
    const count = recurrenceOf(weekly);
    const until = recurrenceOf({ ...weekly, endKind: 'until' });
    const edit = recurrenceOf({ ...weekly, editId: 'one' });
    // Assert
    expect(count).toEqual({ kind: 'weekly', end: { kind: 'count', count: 3 } });
    expect(until).toEqual({
        kind: 'weekly',
        end: { kind: 'until', date: '2028-02-01' },
    });
    expect(edit).toEqual({ kind: 'none' });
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
    // Arrange
    const next = EMPTY_MEETING;
    // Act
    const result = refreshEditor(editor, account, eventId, next);
    // Assert
    expect(result).toEqual({
        account,
        eventId,
        base: EMPTY_MEETING,
        draft: EMPTY_MEETING,
    });
});

it('merges updated labels by task ID without losing local edits, new tasks or checkmarks', () => {
    // Arrange
    const updated = {
        ...base,
        category: 'Дизайн',
        important: true,
        tasks: [
            { id: 'b', text: 'Отправить', done: false },
            { id: 'a', text: 'Проверить', done: false },
        ],
    };
    // Act
    const result = refreshEditor(editor, 'work', 'review', updated);
    // Assert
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
