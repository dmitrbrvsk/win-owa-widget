import { expect, it } from 'vitest';

import { type EventDetails } from '../src/shared/types';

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
