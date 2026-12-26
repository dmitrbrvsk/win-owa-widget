import { expect, it, vi } from 'vitest';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

const period = { start: '2027-01-12T10:00:00.000Z', end: '2027-01-12T11:00:00.000Z' };
const draft = {
    ...period,
    title: 'Review',
    location: 'Room',
    body: 'Agenda',
    requiredAttendees: ['guest@example.org'],
    optionalAttendees: [],
    recurrence: { kind: 'none' },
};
async function withMeeting() {
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    h.prompt.mockResolvedValue({ response: 1 });
    await h.call('popup', 'createMeeting', draft);
    const { events } = await h.snap();
    const { id } = events.find((e) => e.title === draft.title)!;
    const invited = events.find(
        (e) => !e.isOrganizer && !e.isCancelled && e.changeKey && e.responseType !== 'declined',
    )!;
    const reply = { eventId: invited.id, action: 'decline', comment: 'Unavailable' };
    h.prompt.mockClear();
    return { ...h, service: runtime.service, id, reply };
}

it('opens an occurrence at the proposed time and rejects stale or missing change keys', async () => {
    // Arrange
    const h = await withMeeting();
    const before = await h.service.meetingBefore(h.id, true);
    vi.spyOn(h.service, 'meetingBefore').mockResolvedValue({
        ...before,
        occurrence: true,
        changeKey: 'current',
    });
    const slot = { start: '2027-01-12T13:00:00.000Z', end: '2027-01-12T13:30:00.000Z' };
    const input = { ...draft, ...slot, id: h.id };
    const update = vi.spyOn(h.service, 'updateMeeting').mockResolvedValue(undefined);

    // Act
    await h.call('popup', 'openEditMeeting', h.id, slot);
    const prefill = await h.call('create', 'getCreatePrefill');
    const missing = await h.call('create', 'editMeeting', input).catch((e: unknown) => e);
    const stale = await h.call('create', 'editMeeting', input, 'old').catch((e: unknown) => e);
    const result = await h.call('create', 'editMeeting', input, 'current');

    // Assert
    expect(prefill).toMatchObject({ ...slot, editChangeKey: 'current' });
    expect(missing).toBeInstanceOf(Error);
    expect(stale).toBeInstanceOf(Error);
    expect(result).toMatchObject({ status: 'updated' });
    expect(update).toHaveBeenCalledOnce();
});

it.each(['privacy', 'removed'])(
    'does not open a stale editor after a delayed lookup (%s)',
    async (reason) => {
        // Arrange
        const h = await withMeeting();
        const before = await h.service.meetingBefore(h.id, true);
        const lookup = Promise.withResolvers<typeof before>();
        vi.spyOn(h.service, 'meetingBefore').mockReturnValue(lookup.promise);

        // Act
        const opening = h.call('popup', 'openEditMeeting', h.id);
        if (reason === 'privacy') await h.call('popup', 'setPrivacyMode', true);
        else h.service.events = h.service.events.filter((e) => e.id !== h.id);
        lookup.resolve(before);

        // Assert
        if (reason === 'privacy') await expect(opening).resolves.toBeUndefined();
        else await expect(opening).rejects.toThrow();
        expect(() => h.win('create')).toThrow('Missing window');
    },
);

it.each([503, undefined])(
    'reports Exchange failures for each operation and frees the gate (HTTP %s)',
    async (status) => {
        // Arrange
        const h = await withMeeting();
        const { OwaError } = await import('../src/main/owa/errors');
        const error = new OwaError('server', 'Exchange unavailable', status);
        vi.spyOn(h.service, 'createMeeting').mockRejectedValue(error);
        vi.spyOn(h.service, 'meetingBefore').mockRejectedValue(error);
        vi.spyOn(h.service, 'respond').mockRejectedValue(error);

        // Act
        const results = [];
        for (const [name, input] of [
            ['createMeeting', draft],
            ['editMeeting', { ...draft, id: h.id, title: 'Edit' }],
            ['replyToMeeting', h.reply],
            ['cancelMeeting', h.id],
        ] as const) {
            // eslint-disable-next-line no-await-in-loop -- Each operation must release the shared gate before the next request.
            results.push(await h.call('popup', name, input).catch((e: unknown) => e));
        }

        // Assert
        expect(results).toHaveLength(4);
        for (const result of results) expect(result).toBe(error);
    },
);

it.each(['cancelMeeting', 'replyToMeeting'] as const)(
    'blocks %s if the account changes after confirmation',
    async (action) => {
        // Arrange
        const h = await withMeeting();
        const revision = h.service.accountRevision;
        const send = vi.spyOn(h.service, 'respond');
        const cancel = vi.spyOn(h.service, 'cancelMeeting');
        const dialogs = await import('../src/main/meeting-dialogs');
        vi.spyOn(
            dialogs,
            action === 'cancelMeeting' ? 'confirmCancellation' : 'confirmReply',
        ).mockImplementation(async () => {
            vi.spyOn(h.service, 'accountRevision', 'get').mockReturnValue(revision + 1);
            return true;
        });

        // Act
        const result = h.call('popup', action, action === 'cancelMeeting' ? h.id : h.reply);

        // Assert
        await expect(result).rejects.toThrow('Аккаунт изменился');
        expect(send).not.toHaveBeenCalled();
        expect(cancel).not.toHaveBeenCalled();
    },
);

it('limits automatic approval to development and keeps native confirmation in installed builds', async () => {
    // Arrange
    const h = await withMeeting();
    process.env.OWA_E2E_AUTOCONFIRM = '1';

    // Act
    await h.call('popup', 'createMeeting', { ...draft, title: 'Auto' });
    await h.call('popup', 'replyToMeeting', h.reply);
    await h.call('popup', 'cancelMeeting', h.id);
    const automatic = h.prompt.mock.calls.length;
    h.app.isPackaged = true;
    h.prompt.mockResolvedValueOnce({ response: 0 });
    const result = await h.call('popup', 'createMeeting', draft);

    // Assert
    expect(automatic).toBe(0);
    expect(h.prompt).toHaveBeenCalledOnce();
    expect(result).toEqual({ status: 'cancelled' });
});

it('allows a single confirmation and ignores answers after a profile change', async () => {
    // Arrange
    const h = await online();
    const { askNative } = await import('../src/main/meeting-dialogs');
    const { runtime } = await import('../src/main/app-runtime');
    const answer = Promise.withResolvers<{ response: number }>();
    h.prompt.mockReturnValueOnce(answer.promise);

    // Act
    const first = askNative({ message: 'Review' });
    const duplicate = await askNative({ message: 'Other' }).catch((e: unknown) => e);
    runtime.accounts!.revision += 1;
    answer.resolve({ response: 1 });

    // Assert
    expect(String(duplicate)).toContain('Уже открыто');
    await expect(first).rejects.toThrow('Аккаунт изменился');
    await expect(askNative({ message: 'Retry' })).resolves.toBe(1);
});

it.each(['getDetails', 'getAttendeesForSearch'] as const)(
    'discards %s across account revisions',
    async (method) => {
        // Arrange
        const h = await withMeeting();
        const revision = h.service.accountRevision;
        const change = () =>
            vi.spyOn(h.service, 'accountRevision', 'get').mockReturnValue(revision + 1);
        vi.spyOn(h.service, 'details').mockImplementation(async () => {
            change();
            return { attendees: [] };
        });
        vi.spyOn(h.service, 'attendeesForSearch').mockImplementation(async () => {
            change();
            return [];
        });

        // Act
        const result = h.call('popup', method, h.id);

        // Assert
        await expect(result).rejects.toThrow('Аккаунт изменился');
    },
);
