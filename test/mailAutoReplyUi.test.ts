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
