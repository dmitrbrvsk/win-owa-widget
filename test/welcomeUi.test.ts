// @vitest-environment jsdom
import { act, createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { Welcome } from '../src/renderer/Welcome';
import { dict } from '../src/shared/i18n';
import { type OwaApi } from '../src/shared/types';

import { button, click, key, render, snapshot, t } from './uiWidget';

const api = vi.hoisted(() => ({
    finishWelcome: vi.fn<OwaApi['finishWelcome']>(),
    openPrivacyPolicy: vi.fn<OwaApi['openPrivacyPolicy']>(),
}));
vi.mock('../src/renderer/api', () => ({ api }));

beforeEach(() => {
    api.finishWelcome.mockResolvedValue(undefined);
    api.openPrivacyPolicy.mockResolvedValue(undefined);
});

async function firstRun() {
    await render(createElement(Welcome, { snap: snapshot() }));
    await click(t.welcomeStep(5, 5));
}

it('saves only explicitly selected preferences and preserves them across navigation', async () => {
    await firstRun();
    expect(button(t.launchAtLogin).getAttribute('aria-checked')).toBe('false');
    expect(button(t.updatesAuto).getAttribute('aria-checked')).toBe('false');
    await click(t.updatesAuto);
    await key(window, 'ArrowLeft');
    expect(document.querySelector('[role=switch]')).toBeNull();
    await key(window, 'ArrowRight');
    expect(button(t.updatesAuto).getAttribute('aria-checked')).toBe('true');
    expect(api.finishWelcome).not.toHaveBeenCalled();
    await click('Save and continue');
    expect(api.finishWelcome).toHaveBeenCalledExactlyOnceWith(true, {
        launchAtLogin: false,
        checkUpdates: true,
    });
});

it.each(['escape', 'skip', 'close'])('discards unsaved choices on %s', async (exit) => {
    await firstRun();
    await click(t.launchAtLogin);
    if (exit === 'escape') await key(window, 'Escape');
    else await click(exit === 'skip' ? t.welcomeSkip : t.close);
    expect(api.finishWelcome).toHaveBeenCalledExactlyOnceWith(false, undefined);
});

it('does not prompt for consent again when replaying the tour in Russian', async () => {
    const snap = snapshot();
    snap.settings = { ...snap.settings, language: 'ru', welcomeDone: true };
    const ru = dict('ru');
    await render(createElement(Welcome, { snap }));
    await click(ru.welcomeStep(4, 4));
    expect(document.querySelector('[role=switch]')).toBeNull();
    await click(ru.welcomeDone);
    expect(api.finishWelcome).toHaveBeenCalledExactlyOnceWith(false, undefined);
});

it('reports a policy link failure and lets the user retry without submitting preferences', async () => {
    api.openPrivacyPolicy.mockRejectedValueOnce(new Error('Browser unavailable'));
    await firstRun();
    await click('Privacy policy on GitHub');
    expect(document.querySelector('[role=alert]')?.textContent).toBe('Browser unavailable');
    await click('Privacy policy on GitHub');
    expect(api.openPrivacyPolicy).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role=alert]')).toBeNull();
    expect(api.finishWelcome).not.toHaveBeenCalled();
});

it('prevents a second save while pending and keeps the choices after failure', async () => {
    const pending = Promise.withResolvers<void>();
    api.finishWelcome.mockReturnValueOnce(pending.promise);
    await firstRun();
    await click(t.launchAtLogin);
    await click('Save and continue');
    await click('Save and continue');
    expect(api.finishWelcome).toHaveBeenCalledTimes(1);
    await act(async () => pending.reject(new Error('Write failed')));
    expect(document.querySelector('[role=alert]')?.textContent).toBe('Write failed');
    await click('Save and continue');
    expect(api.finishWelcome).toHaveBeenLastCalledWith(true, {
        launchAtLogin: true,
        checkUpdates: false,
    });
    expect(document.querySelector('[role=alert]')).toBeNull();
});
