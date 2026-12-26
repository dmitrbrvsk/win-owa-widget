import { expect, it } from 'vitest';

import { bootWidget } from './widgetRuntime';

const period = { start: '2027-01-12T10:00:00.000Z', end: '2027-01-12T11:00:00.000Z' };
const draft = {
    ...period,
    title: 'Budget review',
    location: 'Room 7',
    body: 'Agenda',
    requiredAttendees: ['guest@example.org'],
    optionalAttendees: [],
    recurrence: { kind: 'none' },
};

it('creates, edits and cancels one meeting only after the respective approvals', async () => {
    // Arrange
    const h = await bootWidget();
    await h.call('popup', 'openCreateMeeting');
    const before = (await h.snap()).events.length;

    // Act
    const cancelled = await h.call('create', 'createMeeting', draft);
    const untouched = (await h.snap()).events;
    h.prompt.mockResolvedValue({ response: 1 });
    const created = await h.call('create', 'createMeeting', draft);
    const { id } = (await h.snap()).events.find((e) => e.title === draft.title)!;
    await h.call('popup', 'openEditMeeting', id);
    const prefill = await h.call('create', 'getCreatePrefill');
    const input = { ...draft, id, title: 'Revised' };

    const stale = await h
        .call('create', 'editMeeting', input, 'stale')
        .catch((error: unknown) => error);
    const updated = await h.call('create', 'editMeeting', input);
    const title = (await h.snap()).events.find((e) => e.id === id)?.title;
    const unchanged = await h.call('create', 'editMeeting', input).catch((error: unknown) => error);
    const removed = await h.call('popup', 'cancelMeeting', id);
    const remaining = (await h.snap()).events;
    const repeated = await h.call('popup', 'cancelMeeting', id).catch((error: unknown) => error);
    // Assert
    expect(cancelled).toEqual({ status: 'cancelled' });
    expect(untouched).toHaveLength(before);
    expect(created).toEqual({
        status: 'created',
        invited: 1,
    });
    expect(prefill).toMatchObject({
        editId: id,
        title: draft.title,
        attendees: draft.requiredAttendees,
    });
    expect(stale).toBeInstanceOf(Error);
    expect(updated).toEqual({ status: 'updated', invited: 1 });
    expect(title).toBe('Revised');
    expect(String(unchanged)).toContain('не изменилось');
    expect(removed).toEqual({ status: 'cancelledMeeting', invited: 1 });
    expect(remaining.some((e) => e.id === id)).toBe(false);
    expect(repeated).toBeInstanceOf(Error);
    expect(h.prompt).toHaveBeenCalledTimes(4);
    expect(h.net.request).not.toHaveBeenCalled();
});

it('blocks double submission and releases the gate after a failed dialog', async () => {
    // Arrange
    const h = await bootWidget();
    const pending = Promise.withResolvers<{ response: number }>();
    h.prompt.mockReturnValueOnce(pending.promise);

    // Act
    const first = h.call('popup', 'createMeeting', draft);
    const duplicate = await h
        .call('popup', 'createMeeting', draft)
        .catch((error: unknown) => error);
    pending.reject(new Error('Dialog closed'));
    const failure = await first.catch((error: unknown) => error);
    const retry = await h.call('popup', 'createMeeting', draft);

    // Assert
    expect(duplicate).toBeInstanceOf(Error);
    expect(String(duplicate)).toContain('Предыдущий запрос');
    expect(String(failure)).toContain('Dialog closed');
    expect(retry).toEqual({ status: 'cancelled' });
    expect(h.prompt).toHaveBeenCalledTimes(2);
});

it('handles replies, keeps declined prompts unchanged and refreshes the snapshot after RSVP', async () => {
    // Arrange
    const h = await bootWidget();
    const event = (await h.snap()).events.find(
        (e) => !e.isOrganizer && !e.isCancelled && e.changeKey && e.responseType !== 'declined',
    )!;
    const reply = { eventId: event.id, action: 'decline', comment: 'On leave' };

    // Act
    const cancelled = await h.call('popup', 'replyToMeeting', reply);
    const original = (await h.snap()).events.find((e) => e.id === event.id);
    h.prompt.mockResolvedValueOnce({ response: 1 });
    const sent = await h.call('popup', 'replyToMeeting', reply);
    const declined = (await h.snap()).events.find((e) => e.id === event.id)?.responseType;
    await h.call('popup', 'respond', event.id, 'tentative');

    // Assert
    expect(cancelled).toEqual({ status: 'cancelled' });
    expect(original).toEqual(event);
    expect(declined).toBe('declined');
    expect(sent).toEqual({
        status: 'replied',
        invited: 1,
    });
    expect((await h.snap()).events.find((e) => e.id === event.id)?.responseType).toBe('tentative');
    await expect(h.call('popup', 'replyToMeeting', { ...reply, comment: '' })).rejects.toThrow();
});

it.each(['en', 'ru'])('preserves local notes when deletion is declined in %s', async (lang) => {
    // Arrange
    const h = await bootWidget(true, lang);
    const { id } = (await h.snap()).events[0];

    // Act
    const initial = await h.call('popup', 'clearNotes');
    const invalid = await h.call('popup', 'setNote', id, 42).catch((error: unknown) => error);
    await h.call('popup', 'setNote', id, 'Draft');
    const cancelled = await h.call('popup', 'clearNotes');
    const note = await h.call('popup', 'getNote', id);
    h.prompt.mockResolvedValueOnce({ response: 1 });

    // Assert
    expect(initial).toBe(0);
    expect(invalid).toBeInstanceOf(Error);
    expect(String(invalid)).toContain('текстом');
    expect(cancelled).toBe(0);
    expect(note).toBe('Draft');
    expect(await h.call('popup', 'clearNotes')).toBe(1);
    expect((await h.snap()).noteIds).toEqual([]);
});

it('rejects a stale vacation selection before opening the native confirmation', async () => {
    const h = await bootWidget();
    const event = (await h.snap()).events.find(
        (e) =>
            !e.isOrganizer &&
            !e.isCancelled &&
            e.changeKey &&
            e.responseType !== 'declined' &&
            Date.parse(e.end) > Date.now(),
    )!;
    const reply = {
        eventId: event.id,
        action: 'decline',
        comment: 'On leave',
        expectedChangeKey: event.changeKey,
    };

    await expect(
        h.call('popup', 'replyToMeeting', { ...reply, expectedChangeKey: 'stale' }),
    ).rejects.toThrow();
    expect(h.prompt).not.toHaveBeenCalled();
    expect(await h.call('popup', 'replyToMeeting', reply)).toEqual({ status: 'cancelled' });
    expect(h.prompt).toHaveBeenCalledOnce();
    expect(h.net.request).not.toHaveBeenCalled();
});
