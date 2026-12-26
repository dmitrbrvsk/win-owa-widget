import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createCalendarToolbox } from '../src/main/mcp/calendarToolsFactory';
import { prepareUpdate } from '../src/main/mcp/meetingUpdates';
import { MeetingGate } from '../src/main/meetingGate';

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

it('previews the proposed time and alternatives without making a change or disclosing titles', async () => {
    const blocker = event({ id: 'conflicting-id', title: 'private', start, end });
    const env = setup(
        { events: [owned, blocker] },
        { ...allAccess(), allowEdit: true, allowTitles: false },
    );
    env.deps.editMeeting = vi.fn(async () => true);
    vi.mocked(env.deps.availability).mockImplementation(async (request) => ({
        ...request,
        self: { email: 'me@example.test', digits: '0'.repeat(340) },
        slotMinutes: 30,
        people: request.emails.map((email) => ({ email, digits: '0'.repeat(340) })),
    }));
    const args = { event_id: env.ids.idFor(owned.id), start, end, preview: true };
    const result = await call('reschedule_meeting', args, env);
    expect(result).toMatchObject({
        updated: false,
        available: false,
        total_conflicts: 1,
        partial: false,
    });
    expect(result?.alternatives).toHaveLength(3);
    expect(JSON.stringify(result)).not.toContain('private');
    env.view.events = [owned];
    expect(await call('reschedule_meeting', args, env)).toMatchObject({ available: true });
    env.ctx.access.allowDetails = false;
    await expect(call('reschedule_meeting', args, env)).rejects.toMatchObject({
        code: 'setting_disabled',
    });
    expect(env.deps.editMeeting).not.toHaveBeenCalled();
});

it('rechecks the version, approval and account before sending an Exchange update', async () => {
    const env = setup({ events: [owned] }, { ...allAccess(), allowEdit: true });
    const service = {
        accountRevision: 1,
        settings: { privacyMode: false },
        meetingBefore: vi.fn(async () => ({ ...before, changeKey: 'stale' })),
        ownAddress: vi.fn(async () => 'me@example.test'),
        updateMeeting: vi.fn(async () => {}),
    };
    const confirm = vi.fn(async () => false);
    const tools = createCalendarToolbox({
        service: service as unknown as Parameters<typeof createCalendarToolbox>[0]['service'],
        confirm,
        english: () => true,
        gate: new MeetingGate(),
    });
    const move = () =>
        tools.handle(
            'reschedule_meeting',
            { event_id: env.ids.idFor(owned.id), start, end },
            env.ctx,
        );
    await expect(move()).rejects.toMatchObject({ code: 'unavailable' });
    expect(confirm).not.toHaveBeenCalled();
    service.meetingBefore.mockResolvedValue({ ...before, changeKey: 'key' });
    expect(await move()).toMatchObject({ updated: false });
    confirm.mockImplementationOnce(async () => {
        service.accountRevision += 1;
        return true;
    });
    await expect(move()).rejects.toMatchObject({ code: 'unavailable' });
    expect(service.updateMeeting).not.toHaveBeenCalled();
    confirm.mockResolvedValue(true);
    expect(await move()).toMatchObject({ updated: true });
    expect(service.updateMeeting).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ changeKey: 'key', occurrence: true }),
        expect.objectContaining({
            start: new Date(start).toISOString(),
            end: new Date(end).toISOString(),
        }),
        ['start', 'end'],
    );
});
