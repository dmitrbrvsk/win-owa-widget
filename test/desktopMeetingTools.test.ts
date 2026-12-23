import { expect, it, vi } from 'vitest';

import { type EventDetails } from '../src/shared/types';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

it('opens only attachments of this meeting in the demo, even on repeated requests', async () => {
    const h = await bootWidget();
    const { events } = await h.snap();
    const event = events.find((e) => e.hasAttachments)!;
    const details = (await h.call('popup', 'getDetails', event.id)) as EventDetails;
    expect(details.attachments).toHaveLength(2);
    const file = details.attachments![0];
    const other = events.find((e) => !e.hasAttachments)!;
    await expect(h.call('popup', 'meetingFiles', other.id, 'preview', file.id)).rejects.toThrow();
    const preview = (await h.call('popup', 'meetingFiles', event.id, 'preview', file.id)) as {
        text: string;
    };
    expect(preview.text).toContain('Design');
    await expect(h.call('popup', 'meetingFiles', event.id, 'save', file.id)).resolves.toEqual({});
    expect(h.net.request).not.toHaveBeenCalled();
});
it('confirms removals, leaves active meetings alone and prevents replay', async () => {
    const h = await bootWidget();
    const { events } = await h.snap();
    const { id } = events.find((e) => e.isCancelled)!;
    await expect(
        h.call('popup', 'deleteCancelled', events.find((e) => !e.isCancelled)!.id, true),
    ).rejects.toThrow();
    await expect(h.call('popup', 'deleteCancelled', id, false)).resolves.toBeNull();
    h.prompt.mockResolvedValue({ response: 1 });
    await expect(h.call('popup', 'deleteCancelled', id, true)).resolves.toEqual({
        removed: 1,
        failed: 0,
    });
    await expect(h.call('popup', 'deleteCancelled', id, false)).rejects.toThrow();
    expect((await h.snap()).events).toEqual(events.filter((e) => !e.isCancelled));
    expect(h.net.request).not.toHaveBeenCalled();
});
it('validates reply options and routes a silent series reply through the desktop bridge', async () => {
    const h = await bootWidget();
    const { id } = (await h.snap()).events.find((e) => e.isRecurring && !e.isOrganizer)!;
    await expect(
        h.call('popup', 'respond', id, 'decline', { series: true, notify: 'false' }),
    ).rejects.toThrow();
    await h.call('popup', 'respond', id, 'tentative', { series: true, notify: false });
    expect((await h.snap()).events.find((e) => e.id === id)?.responseType).toBe('tentative');
    expect(h.net.request).not.toHaveBeenCalled();
});

it('finishes a confirmed batch even if a refresh already dropped the selected item', async () => {
    const h = await online();
    const [first, second] = h.events.slice(2, 4).map((e) => ({ ...e, isCancelled: true }));
    await h.sync([first, second]);
    const { id } = (await h.snap()).events[0];
    h.client.deleteCancelled
        .mockImplementationOnce(async () => {
            await h.sync([second]);
        })
        .mockResolvedValueOnce(undefined);
    const result = await h.call('popup', 'deleteCancelled', id, true);
    expect(result).toEqual({ removed: 2, failed: 0 });
    expect(h.client.deleteCancelled.mock.calls.map(([raw]) => String(raw))).toEqual([
        first.id,
        second.id,
    ]);
});
it('does not send a series comment on a different revision after the prompt opens', async () => {
    const h = await online();
    const event = { ...h.events[2], isRecurring: true, seriesId: 'weekly' };
    await h.sync([event]);
    const { id } = (await h.snap()).events[0];
    h.prompt.mockImplementationOnce(async () => {
        await h.sync([{ ...event, changeKey: 'new-key', title: 'Changed while confirming' }]);
        return { response: 1 };
    });
    const answer = h.call('popup', 'replyToMeeting', {
        eventId: id,
        action: 'accept',
        comment: 'Works',
        series: true,
    });
    await expect(answer).rejects.toThrow();
    expect(h.client.respond).not.toHaveBeenCalled();
});

it('keeps the original formatted agenda in demo mode when only the title is edited', async () => {
    const h = await bootWidget();
    const agenda = [{ tag: 'strong', children: ['Budget'] }];
    const draft = {
        title: 'Review',
        body: 'Budget',
        agenda,
        requiredAttendees: [],
        optionalAttendees: [],
        location: '',
        start: '2027-01-12T10:00:00Z',
        end: '2027-01-12T11:00:00Z',
        recurrence: { kind: 'none' },
    };
    h.prompt.mockResolvedValue({ response: 1 });
    await h.call('popup', 'createMeeting', draft);
    const { id } = (await h.snap()).events.find((e) => e.title === 'Review')!;
    await h.call('popup', 'editMeeting', { ...draft, id, title: 'Review 2', agenda: undefined });
    expect(await h.call('popup', 'getDetails', id)).toMatchObject({ agenda });
});

it.each(['save', 'remove', 'reply'])(
    'keeps the tray popup open while its %s dialog owns focus and releases the guard afterward',
    async (operation) => {
        const h = await bootWidget();
        const popup = h.win('popup');
        popup.show();
        const { events } = await h.snap();
        const loseFocus = () => {
            popup.emit('blur');
        };
        if (operation === 'save') {
            const { dialog } = await import('electron');
            vi.spyOn(dialog, 'showSaveDialog').mockImplementationOnce(async () => {
                loseFocus();
                return { canceled: true, filePath: '' };
            });
            await h.call(
                'popup',
                'meetingFiles',
                events.find((e) => e.hasAttachments)!.id,
                'save',
                'demo-outline',
            );
        } else {
            h.prompt.mockImplementationOnce(async () => {
                loseFocus();
                return { response: 0 };
            });
            if (operation === 'remove')
                await h.call(
                    'popup',
                    'deleteCancelled',
                    events.find((e) => e.isCancelled)!.id,
                    false,
                );
            else
                await h.call('popup', 'replyToMeeting', {
                    eventId: events.find((e) => e.isRecurring && !e.isOrganizer)!.id,
                    action: 'accept',
                    comment: 'Yes',
                    series: true,
                });
        }
        expect(popup.visible).toBe(true);
        popup.emit('blur');
        expect(popup.visible).toBe(false);
    },
);
