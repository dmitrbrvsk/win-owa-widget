// @vitest-environment jsdom
import { act, createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { type ReplyMode, ReplyPanel } from '../src/renderer/ReplyPanel';
import { type CreateMeetingResult, type OwaApi } from '../src/shared/types';

import { button, click, meeting, render, t, typeText } from './uiWidget';

const api = vi.hoisted(() => ({ replyToMeeting: vi.fn<OwaApi['replyToMeeting']>() }));
vi.mock('../src/renderer/api', () => ({ api }));

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-11T09:00:00+03:00'));
});

async function openReply(mode: ReplyMode) {
    const onClose = vi.fn();
    const toast = vi.fn();
    await render(
        createElement(ReplyPanel, {
            event: meeting,
            events: [meeting],
            mode,
            t,
            lang: 'en',
            onClose,
            toast,
        }),
    );
    return {
        onClose,
        toast,
        comment: document.querySelector('textarea')!,
        send: button(t.replySend),
    };
}

it('requires a nonblank comment and blocks a second reply during confirmation', async () => {
    const pending = Promise.withResolvers<CreateMeetingResult>();
    api.replyToMeeting.mockReturnValueOnce(pending.promise);
    const { send, comment, toast, onClose } = await openReply('comment');
    await typeText(comment, ' '.repeat(3));
    expect(send.disabled).toBe(true);
    await click(t.decline);
    await typeText(comment, '  On leave  ');
    await click(t.replySend);
    expect(send.disabled).toBe(true);
    await click(t.replySend);
    expect(api.replyToMeeting).toHaveBeenCalledExactlyOnceWith({
        eventId: 'review',
        action: 'decline',
        comment: 'On leave',
    });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => pending.resolve({ status: 'replied', invited: 1 }));
    expect(toast).toHaveBeenCalledWith(t.replySent);
    expect(onClose).toHaveBeenCalledTimes(1);
});

it('keeps the draft after cancellation and a failed retry', async () => {
    api.replyToMeeting
        .mockResolvedValueOnce({ status: 'cancelled' })
        .mockRejectedValueOnce(new Error('Offline'));
    const { send, comment, toast, onClose } = await openReply('comment');
    await typeText(comment, 'See you');
    await click(t.replySend);
    expect(toast).toHaveBeenCalledWith(t.replyNotSent);
    await click(t.replySend);
    expect(toast).toHaveBeenLastCalledWith(`${t.replyFailed}: Offline`);
    expect(send.disabled).toBe(false);
    expect(comment.value).toBe('See you');
    expect(onClose).not.toHaveBeenCalled();
});

it('rejects unchanged, inverted and past times before sending a valid local proposal in UTC', async () => {
    api.replyToMeeting.mockResolvedValueOnce({ status: 'replied', invited: 1 });
    const { send } = await openReply('propose');
    const [from, to] = document.querySelectorAll<HTMLInputElement>('input[type=time]');
    expect(document.body.textContent).toContain(t.replySameTime);
    expect(send.disabled).toBe(true);
    await typeText(from, '12:00');
    expect(document.body.textContent).toContain(t.replyBadTime);
    expect(send.disabled).toBe(true);
    await typeText(from, '08:00');
    expect(document.body.textContent).toContain(t.replyPastTime);
    expect(send.disabled).toBe(true);
    await typeText(to, '12:30');
    await typeText(from, '11:30');
    await click(t.replySend);
    expect(api.replyToMeeting).toHaveBeenCalledExactlyOnceWith({
        eventId: 'review',
        action: 'tentative',
        comment: '',
        proposal: { start: '2027-01-11T08:30:00.000Z', end: '2027-01-11T09:30:00.000Z' },
    });
});
