import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { prepareUpdate } from '../src/main/mcp/meetingUpdates';

import { allAccess, call, setup } from './mcpCalendarEnv';
import { event } from './mcpCatalogFixtures';

beforeEach(() => {
    vi.useFakeTimers().setSystemTime(new Date('2027-10-10T09:00:00Z'));
});
afterEach(() => {
    vi.useRealTimers();
});

const start = '2027-10-12T10:00:00Z';
const end = '2027-10-12T11:00:00Z';
const owned = event({ isOrganizer: true, changeKey: 'key', isRecurring: true });
const before = {
    ...owned,
    body: 'Description',
    location: 'Room',
    requiredAttendees: ['one@example.test'],
    optionalAttendees: [],
    occurrence: true,
};
it('moves one occurrence, preserving the original agenda and attendees', async () => {
    const env = setup({ events: [owned] }, { ...allAccess(), allowEdit: true });
    env.deps.editMeeting = vi.fn(async () => true);
    const eventId = env.ids.idFor(owned.id);
    expect(await call('reschedule_meeting', { event_id: eventId, start, end }, env)).toMatchObject({
        updated: true,
        occurrence: true,
    });
    const plan = prepareUpdate(before, { start, end }, 'en');
    expect(plan.fields).toEqual(['start', 'end']);
    expect(plan.after.body).toBe(before.body);
    expect(plan.pages[0].detail).toContain('Only this occurrence');
});
it('does not treat creation permission as permission to edit', async () => {
    const env = setup({ events: [owned] });
    await expect(
        call('reschedule_meeting', { event_id: env.ids.idFor(owned.id), start, end }, env),
    ).rejects.toMatchObject({ code: 'setting_disabled' });
});
it('confirms the whole replacement body and counts removed recipients', () => {
    const body = `${'a'.repeat(1600)}final words`;
    const change = prepareUpdate(
        { ...before, start, end },
        { title: 'New', agenda: body, required: ['two@example.test'] },
        'en',
    );
    expect(change.recipients).toBe(2);
    expect(change.fields).toEqual(expect.arrayContaining(['body', 'title', 'requiredAttendees']));
    const text = change.pages.map((p) => p.detail).join('');
    expect(text).toContain(body);
    expect(text).toContain('one@example.test');
    expect(text).toContain('two@example.test');
    expect(change.after.location).toBe(before.location);
});
it('refuses to silently drop attendees with missing addresses', () => {
    expect(() =>
        prepareUpdate(
            { ...before, start, end, withoutEmail: ['required'] },
            { required: [] },
            'en',
        ),
    ).toThrow(/SMTP/);
});
it('rejects unknown fields and incomplete times', async () => {
    const env = setup({ events: [owned] }, { ...allAccess(), allowEdit: true });
    await expect(
        call('update_meeting', { event_id: env.ids.idFor(owned.id), id: 'raw' }, env),
    ).rejects.toMatchObject({ code: 'invalid_argument' });
    expect(() => prepareUpdate(before, { start }, 'ru')).toThrow();
});
