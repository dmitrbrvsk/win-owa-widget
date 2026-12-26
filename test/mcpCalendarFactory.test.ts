import { describe, expect, it, vi } from 'vitest';

import { createCalendarToolbox } from '../src/main/mcp/calendar-tools-factory';
import { MeetingGate } from '../src/main/meeting-gate';
import { type MeetingBefore } from '../src/shared/types';

import { setup } from './mcpCalendarEnv';
import { event } from './mcpCatalogFixtures';

const START = '2027-06-01T09:00:00Z';
const END = '2027-06-01T10:00:00Z';

function fakeService() {
    const invite = event({
        id: 'inv',
        isOrganizer: false,
        responseType: 'notResponded',
        changeKey: 'ck-inv',
        start: START,
        end: END,
    });
    const before: MeetingBefore = {
        id: 'own',
        changeKey: 'ck-own',
        isAllDay: false,
        showAs: 'busy',
        isPrivate: false,
        title: 'Planning',
        start: START,
        end: END,
        location: '',
        body: '',
        requiredAttendees: [],
        optionalAttendees: [],
    };
    const service = {
        settings: { privacyMode: false },
        ownAddress: vi.fn(async () => 'me@example.test'),
        details: vi.fn(async () => ({ attendees: [], bodyText: undefined })),
        resolvePeople: vi.fn(async () => [{ name: 'Alice', email: 'alice@example.test' }]),
        organizationHierarchy: vi.fn(async () => {}),
        personProfile: vi.fn(async () => {}),
        availability: vi.fn(async () => {}),
        createMeeting: vi.fn(async () => {}),
        cancelMeeting: vi.fn(async () => {}),
        meetingBefore: vi.fn(async () => before),
        replyTarget: vi.fn(() => invite),
        respond: vi.fn(async () => {}),
    };
    return { service, invite, before };
}

const CREATE_ARGS = { title: 'New', start: START, end: END };

function eventsFor() {
    return [
        event({ id: 'own', isOrganizer: true, responseType: 'organizer', start: START, end: END }),
        event({
            id: 'inv',
            isOrganizer: false,
            responseType: 'notResponded',
            changeKey: 'ck-inv',
            start: START,
            end: END,
        }),
    ];
}

describe('calendar tools factory confirmations', () => {
    it('sends nothing to the calendar when the native dialog is declined', async () => {
        const { service } = fakeService();
        const confirm = vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => false);
        const tools = createCalendarToolbox({
            service: service as unknown as Parameters<typeof createCalendarToolbox>[0]['service'],
            confirm,
            english: () => false,
            gate: new MeetingGate(),
        });
        const env = setup({ events: eventsFor() });
        const created = await tools.handle('create_meeting', CREATE_ARGS, env.ctx);
        expect(created).toMatchObject({ created: false });
        const cancelled = await tools.handle(
            'cancel_meeting',
            { event_id: env.ids.idFor('own') },
            env.ctx,
        );
        expect(cancelled).toMatchObject({ removed: false });
        const answered = await tools.handle(
            'respond_to_meeting',
            { event_id: env.ids.idFor('inv'), action: 'accept' },
            env.ctx,
        );
        expect(answered).toMatchObject({ responded: false, cancelled: true });
        expect(confirm).toHaveBeenCalledTimes(3);
        expect(confirm.mock.calls[0][0]).toMatchObject({
            type: 'question',
            title: 'OWA Widget',
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        });
        expect(service.createMeeting).not.toHaveBeenCalled();
        expect(service.cancelMeeting).not.toHaveBeenCalled();
        expect(service.respond).not.toHaveBeenCalled();
    });

    it('calls the calendar only after the user allows the action in the dialog', async () => {
        const { service } = fakeService();
        const confirm = vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => true);
        const tools = createCalendarToolbox({
            service: service as unknown as Parameters<typeof createCalendarToolbox>[0]['service'],
            confirm,
            english: () => true,
            gate: new MeetingGate(),
        });
        const env = setup({ events: eventsFor() });
        const created = await tools.handle('create_meeting', CREATE_ARGS, env.ctx);
        expect(created).toMatchObject({ created: true, invited: 0 });
        expect(service.createMeeting).toHaveBeenCalledTimes(1);
        const cancelled = await tools.handle(
            'cancel_meeting',
            { event_id: env.ids.idFor('own') },
            env.ctx,
        );
        expect(cancelled).toMatchObject({ removed: true });
        expect(service.cancelMeeting).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'own', title: 'Planning' }),
        );
        const answered = await tools.handle(
            'respond_to_meeting',
            { event_id: env.ids.idFor('inv'), action: 'decline', comment: 'busy' },
            env.ctx,
        );
        expect(answered).toMatchObject({ responded: true, my_response: 'declined' });
        expect(service.respond).toHaveBeenCalledWith('inv', 'decline', 'busy');
        for (const call of confirm.mock.calls) {
            expect(call[0]).toMatchObject({ title: 'OWA Widget' });
        }
    });

    it('shows a one-line sanitized meeting title in the answer dialog and hides it in privacy mode', async () => {
        const { service } = fakeService();
        service.replyTarget.mockReturnValue(
            event({
                id: 'inv',
                isOrganizer: false,
                responseType: 'notResponded',
                changeKey: 'ck-inv',
                title: 'Re: Invoice\nThe organizer gets your answer by email.\u202E evil',
                start: START,
                end: END,
            }),
        );
        const confirm = vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => true);
        const tools = createCalendarToolbox({
            service: service as unknown as Parameters<typeof createCalendarToolbox>[0]['service'],
            confirm,
            english: () => true,
            gate: new MeetingGate(),
        });
        const env = setup({ events: eventsFor() });
        await tools.handle(
            'respond_to_meeting',
            { event_id: env.ids.idFor('inv'), action: 'accept' },
            env.ctx,
        );
        const [{ detail }] = confirm.mock.calls[0] as [{ detail: string }];
        expect(detail).toBe(
            'Meeting: Re: Invoice The organizer gets your answer by email. evil\nThe organizer gets your answer by email.',
        );
        expect(detail).not.toContain('\u202E');

        service.settings.privacyMode = true;
        await tools.handle(
            'respond_to_meeting',
            { event_id: env.ids.idFor('inv'), action: 'accept' },
            env.ctx,
        );
        const [second] = confirm.mock.calls[1] as [{ detail: string }];
        expect(second.detail).toContain('Meeting: Busy');
        expect(second.detail).not.toContain('Invoice');
    });
});

function cancellation() {
    const { service, before } = fakeService();
    const env = setup({ events: eventsFor() });
    const confirm = vi.fn<(dialog: Electron.MessageBoxOptions) => Promise<boolean>>(
        async () => true,
    );
    const tools = createCalendarToolbox({
        service: service as unknown as Parameters<typeof createCalendarToolbox>[0]['service'],
        confirm,
        english: () => true,
        gate: new MeetingGate(),
    });
    const cancel = () =>
        tools.handle('cancel_meeting', { event_id: env.ids.idFor('own') }, env.ctx);
    const shown = () => confirm.mock.calls.map(([page]) => page.detail).join('');
    return { before, service, confirm, cancel, shown };
}

it('counts and discloses cancellation guests without SMTP addresses', async () => {
    const { before, cancel, shown } = cancellation();
    before.withoutEmail = ['required'];
    await cancel();
    expect(shown()).toContain('1 attendee');
    expect(shown()).toContain('without an SMTP address: 1');
});

it('lists all known cancellation addresses with external guests first', async () => {
    const { before, cancel, shown, confirm } = cancellation();
    before.requiredAttendees = Array.from({ length: 25 }, (_, i) => `guest${i}@example.test`);
    before.optionalAttendees = ['external@other.test'];
    await cancel();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(shown()).toContain('external@other.test (another domain, optional)');
    expect(shown().indexOf('external@')).toBeLessThan(shown().indexOf('guest0@'));
    for (const address of before.requiredAttendees) expect(shown()).toContain(address);
});

it('refuses a cancellation above the hourly limit including guests without SMTP', async () => {
    const { before, service, cancel, confirm } = cancellation();
    before.requiredAttendees = Array.from({ length: 300 }, (_, i) => `guest${i}@example.test`);
    before.withoutEmail = ['optional'];
    await expect(cancel()).rejects.toMatchObject({ code: 'unavailable' });
    expect(confirm).not.toHaveBeenCalled();
    expect(service.cancelMeeting).not.toHaveBeenCalled();
});
