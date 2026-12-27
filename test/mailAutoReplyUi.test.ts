// @vitest-environment jsdom
import { createElement as h } from 'react';
import { beforeAll, expect, it, vi } from 'vitest';

import { AutoReplyButton } from '../src/renderer/mail-auto-reply';
import { type MailApi } from '../src/shared/mail';

import { button, click, render } from './uiWidget';

const api = vi.hoisted(() => ({}) as Record<keyof MailApi, ReturnType<typeof vi.fn>>);
vi.mock('../src/renderer/api', () => ({ api }));

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal() {
        this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
        this.open = false;
    };
});

const dialog = () => document.querySelector('dialog')!.textContent;

it('shows that the reply is on and turns it off', async () => {
    api.mailAutoReply = vi
        .fn()
        .mockResolvedValue({ state: 'on', message: 'On leave', external: true });
    api.mailAutoReplyOff = vi.fn(async () => true);
    await render(h(AutoReplyButton, { account: 'work', en: true }));
    await click('Auto-reply is on');
    expect(dialog()).toContain('On leave');
    expect(dialog()).toContain('outside the organisation');

    api.mailAutoReply.mockResolvedValue({ state: 'off', message: 'On leave', external: true });
    await click('Turn off');

    expect(api.mailAutoReplyOff).toHaveBeenCalledExactlyOnceWith('work');
    expect(dialog()).toContain('Automatic replies are off');
    expect(button('Auto-reply')).toBeDefined();
});

it('says where a reply is turned on while it is off', async () => {
    api.mailAutoReply = vi.fn().mockResolvedValue({ state: 'off', message: '', external: false });
    await render(h(AutoReplyButton, { account: 'work', en: true }));

    await click('Auto-reply');

    expect(dialog()).toContain('Vacation planner');
    expect(document.querySelector('dialog')!.textContent).not.toContain('Turn off');
});

it('says so when the state cannot be read', async () => {
    api.mailAutoReply = vi.fn().mockRejectedValue(new Error('No access'));
    await render(h(AutoReplyButton, { account: 'work', en: true }));

    await click('Auto-reply');

    expect(document.querySelector('[role=alert]')!.textContent).toBe('No access');
});

it('shows the period of a scheduled reply', async () => {
    api.mailAutoReply = vi.fn().mockResolvedValue({
        state: 'scheduled',
        start: '2027-01-04T06:00:00Z',
        end: '2027-01-11T06:00:00Z',
        message: 'On leave',
        external: false,
    });
    await render(h(AutoReplyButton, { account: 'work', en: true }));

    await click('Auto-reply scheduled');

    expect(dialog()).toMatch(/4 Jan 2027.*11 Jan 2027/);
    expect(dialog()).not.toContain('outside the organisation');
});

it.each([
    ['the confirmation is declined', async () => false, undefined],
    [
        'Exchange refuses',
        async () => {
            throw new Error('Not confirmed');
        },
        'Not confirmed',
    ],
])('keeps the reply on when %s', async (_name, turnOff, problem) => {
    api.mailAutoReply = vi
        .fn()
        .mockResolvedValue({ state: 'on', message: 'On leave', external: false });
    api.mailAutoReplyOff = vi.fn(turnOff);
    await render(h(AutoReplyButton, { account: 'work', en: true }));
    await click('Auto-reply is on');

    await click('Turn off');

    expect(button('Auto-reply is on')).toBeDefined();
    expect(button('Turn off').disabled).toBe(false);
    expect(document.querySelector('[role=alert]')?.textContent).toBe(problem);
    expect(api.mailAutoReply).toHaveBeenCalledTimes(2);
});
