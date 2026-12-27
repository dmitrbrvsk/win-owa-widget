// @vitest-environment jsdom
import { act, createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { type ReplyMode, ReplyPanel } from '../src/renderer/reply-panel';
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
    // Arrange
    const pending = Promise.withResolvers<CreateMeetingResult>();
    api.replyToMeeting.mockReturnValueOnce(pending.promise);
    const { send, comment, toast, onClose } = await openReply('comment');

    // Act
    await typeText(comment, ' '.repeat(3));
    const blankDisabled = send.disabled;
    await click(t.decline);
    await typeText(comment, '  On leave  ');
    await click(t.replySend);
    const pendingDisabled = send.disabled;
    await click(t.replySend);
    const earlyClose = onClose.mock.calls.length;
    await act(async () => pending.resolve({ status: 'replied', invited: 1 }));

    // Assert
    expect(blankDisabled).toBe(true);
    expect(pendingDisabled).toBe(true);
    expect(api.replyToMeeting).toHaveBeenCalledExactlyOnceWith({
        eventId: 'review',
        action: 'decline',
        comment: 'On leave',
    });
    expect(earlyClose).toBe(0);
    expect(toast).toHaveBeenCalledWith(t.replySent, 'done');
    expect(onClose).toHaveBeenCalledTimes(1);
});

it('keeps the draft after cancellation and a failed retry', async () => {
    // Arrange
    api.replyToMeeting
        .mockResolvedValueOnce({ status: 'cancelled' })
        .mockRejectedValueOnce(new Error('Offline'));
    const { send, comment, toast, onClose } = await openReply('comment');

    // Act
    await typeText(comment, 'See you');
    await click(t.replySend);
    await click(t.replySend);

    // Assert
    expect(toast).toHaveBeenCalledWith(t.replyNotSent, 'done');
    expect(toast).toHaveBeenLastCalledWith(`${t.replyFailed}: Offline`);
    expect(send.disabled).toBe(false);
    expect(comment.value).toBe('See you');
    expect(onClose).not.toHaveBeenCalled();
});

it('keeps both proposed times in a single group with distinct labels', async () => {
    await openReply('propose');
    const times = document.querySelectorAll('.reply-panel .time-range input[type=time]');
    expect(Array.from(times, (field) => field.getAttribute('aria-label'))).toEqual([
        t.timeStart,
        t.timeEnd,
    ]);
});

it('rejects unchanged, inverted and past times before sending a valid local proposal in UTC', async () => {
    // Arrange
    api.replyToMeeting.mockResolvedValueOnce({ status: 'replied', invited: 1 });
    const { send } = await openReply('propose');
    const [from, to] = document.querySelectorAll<HTMLInputElement>('input[type=time]');

    // Act
    const unchanged = document.body.textContent;
    const sameDisabled = send.disabled;
    await typeText(from, '12:00');
    const inverted = document.body.textContent;
    const invertedDisabled = send.disabled;
    await typeText(from, '08:00');
    const past = document.body.textContent;
    const pastDisabled = send.disabled;
    await typeText(to, '12:30');
    await typeText(from, '11:30');
    await click(t.replySend);

    // Assert
    expect(unchanged).toContain(t.replySameTime);
    expect(sameDisabled).toBe(true);
    expect(inverted).toContain(t.replyBadTime);
    expect(invertedDisabled).toBe(true);
    expect(past).toContain(t.replyPastTime);
    expect(pastDisabled).toBe(true);
    expect(api.replyToMeeting).toHaveBeenCalledExactlyOnceWith({
        eventId: 'review',
        action: 'tentative',
        comment: '',
        proposal: { start: '2027-01-11T08:30:00.000Z', end: '2027-01-11T09:30:00.000Z' },
    });
});
