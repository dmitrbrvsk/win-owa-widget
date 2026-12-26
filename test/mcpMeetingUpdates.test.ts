import { expect, it, vi } from 'vitest';
import { prepareUpdate } from '../src/main/mcp/meetingUpdates';
import { allAccess, call, setup } from './mcpCalendarEnv';
import { event } from './mcpCatalogFixtures';

const start = '2027-10-12T10:00:00Z',
    end = '2027-10-12T11:00:00Z';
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
    const event_id = env.ids.idFor(owned.id);
    expect(await call('reschedule_meeting', { event_id, start, end }, env)).toMatchObject({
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
