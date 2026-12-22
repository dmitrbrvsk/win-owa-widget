import { expect, it } from 'vitest';

import { privacyPolicyUrl } from '../src/shared/welcome';

import { ipcHarness } from './ipcSecurityHarness';

const both = { launchAtLogin: true, checkUpdates: true };

async function firstRun() {
    const h = ipcHarness(true);
    h.firstRun();
    const [welcome] = h.windows;
    expect(h.service.settings.launchAtLogin).toBe(false);
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(false);
    return { h, welcome };
}

it.each([
    both,
    { ...both, launchAtLogin: false },
    { ...both, checkUpdates: false },
    { launchAtLogin: false, checkUpdates: false },
])('applies independent first-run preferences %o', async (choices) => {
    const { h, welcome } = await firstRun();
    h.confirm.mockResolvedValue({ response: 1 });
    await h.callFrom(welcome, 'finishWelcome', true, choices);
    expect(h.confirm).toHaveBeenCalledTimes(choices.checkUpdates ? 1 : 0);
    expect(h.service.settings.launchAtLogin).toBe(choices.launchAtLogin);
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(choices.checkUpdates);
    expect(h.service.settings.welcomeDone).toBe(true);
    expect(welcome.isDestroyed()).toBe(true);
    expect(h.windows[1].route).toContain('#/settings');
});

it('cancelling the native dialog keeps the tour open and does not apply either choice', async () => {
    const { h, welcome } = await firstRun();
    await h.callFrom(welcome, 'finishWelcome', true, both);
    expect(h.confirm).toHaveBeenCalledOnce();
    expect(welcome.isDestroyed()).toBe(false);
    await h.callFrom(welcome, 'finishWelcome', false);
    expect(h.service.settings.launchAtLogin).toBe(false);
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(false);
    expect(h.service.settings.welcomeDone).toBe(true);
});

it('ignores a delayed approval after the tour closed', async () => {
    const { h, welcome } = await firstRun();
    const approval = Promise.withResolvers<{ response: number }>();
    h.confirm.mockReturnValue(approval.promise);
    const pending = h.callFrom(welcome, 'finishWelcome', true, both);
    welcome.close();
    approval.resolve({ response: 1 });
    await pending;
    expect(h.service.settings.launchAtLogin).toBe(false);
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(false);
});

it('rejects invalid senders and malformed data and keeps saved choices on replay', async () => {
    const { h, welcome } = await firstRun();
    await expect(h.call('finishWelcome', true, both)).rejects.toThrow();
    await expect(
        h.callFrom(welcome, 'finishWelcome', true, { ...both, checkUpdates: 'true' }),
    ).rejects.toThrow();
    expect(h.confirm).not.toHaveBeenCalled();
    h.confirm.mockResolvedValue({ response: 1 });
    await h.callFrom(welcome, 'finishWelcome', true, both);
    await h.call('openWelcome');
    const replay = h.windows[2];
    await expect(
        h.callFrom(replay, 'finishWelcome', true, { launchAtLogin: false, checkUpdates: false }),
    ).rejects.toThrow();
    await h.callFrom(replay, 'finishWelcome', false);
    expect(h.service.settings.launchAtLogin).toBe(true);
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(true);
});

it('does not offer first-run choices when an older profile replays the tour from Settings', async () => {
    const h = ipcHarness(true);
    await h.call('openSettings');
    expect(h.service.settings.welcomeDone).toBe(false);
    await h.callFrom(h.windows[0], 'openWelcome');
    expect(h.service.settings.welcomeDone).toBe(true);
    const replay = h.windows[1];
    await expect(h.callFrom(replay, 'finishWelcome', true, both)).rejects.toThrow();
    await h.callFrom(replay, 'finishWelcome', false);
    expect(h.windows).toHaveLength(2);
    expect(h.confirm).not.toHaveBeenCalled();
    expect(h.service.settings.launchAtLogin).toBe(false);
    expect(h.snapshotUpdate().updateNotice?.enabled).toBe(false);
});

it('opens only the fixed localized policy from the tour and Settings', async () => {
    const { h, welcome } = await firstRun();
    await expect(h.call('openPrivacyPolicy')).rejects.toThrow();
    expect(h.opened).not.toHaveBeenCalled();
    await h.callFrom(welcome, 'openPrivacyPolicy', 'https://other.example');
    expect(h.opened).toHaveBeenCalledWith(privacyPolicyUrl('en'));
    welcome.close();
    h.service.settings = { ...h.service.settings, language: 'ru' };
    await h.callFrom(h.windows[1], 'openPrivacyPolicy');
    expect(h.opened).toHaveBeenLastCalledWith(privacyPolicyUrl('ru'));
});
