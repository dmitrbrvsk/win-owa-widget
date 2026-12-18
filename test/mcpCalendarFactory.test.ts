import { describe, expect, it, vi } from 'vitest';

import { createCalendarToolbox } from '../src/main/mcp/calendarToolsFactory';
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
});
