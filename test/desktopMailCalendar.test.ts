import { expect, it, vi } from 'vitest';

import { online } from './onlineWidget';

const PETR = { name: 'Пётр', email: 'p@example.com' };
const WEEK = { emails: [], start: '2027-01-11T00:00:00.000Z', end: '2027-01-16T00:00:00.000Z' };

/** A connected widget with its mail window open, and what that window may ask the calendar. */
async function openMailWindow() {
    const h = await online();
    const resolveNames = vi.fn(async () => [PETR]);
    Object.assign(h.client, { resolveNames });
    await h.save({ mailEnabled: true });
    await h.call('popup', 'openMail');
    const { runtime } = await import('../src/main/app-runtime');
    return { h, resolveNames, runtime };
}

it('gives the mail window suggestions and busy time of its account', async () => {
    const { h } = await openMailWindow();

    const people = await h.call('mail', 'resolvePeople', 'pet', h.account);
    const busy = await h.call('mail', 'getAvailability', WEEK, h.account);

    expect(people).toEqual([PETR]);
    expect(busy).toMatchObject({ start: WEEK.start });
    expect(busy).toHaveProperty('self.digits');
});

it('refuses the mail window that names another account', async () => {
    const { h, resolveNames } = await openMailWindow();

    await expect(h.call('mail', 'resolvePeople', 'pet', 'other')).rejects.toThrow(
        'Аккаунт изменился',
    );
    await expect(h.call('mail', 'getAvailability', WEEK, 'other')).rejects.toThrow(
        'Аккаунт изменился',
    );
    expect(resolveNames).not.toHaveBeenCalled();
    expect(h.client.getAvailability).not.toHaveBeenCalled();
});

it('tells the mail window nothing in privacy mode', async () => {
    const { h, resolveNames, runtime } = await openMailWindow();
    // Set in place: switching the mode by hand closes the mail window.
    runtime.service.settings.privacyMode = true;

    expect(await h.call('mail', 'resolvePeople', 'pet', h.account)).toEqual([]);
    await expect(h.call('mail', 'getAvailability', WEEK, h.account)).rejects.toThrow(
        'privacy mode',
    );
    expect(resolveNames).not.toHaveBeenCalled();
    expect(h.client.getAvailability).not.toHaveBeenCalled();
});
