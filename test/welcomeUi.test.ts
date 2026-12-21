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
    // Arrange
    await firstRun();

    // Act
    const initialLaunch = button(t.launchAtLogin).getAttribute('aria-checked');
    const initialChecks = button(t.updatesAuto).getAttribute('aria-checked');
    await click(t.updatesAuto);
    await key(window, 'ArrowLeft');
    const hidden = document.querySelector('[role=switch]');
    await key(window, 'ArrowRight');
    const checked = button(t.updatesAuto).getAttribute('aria-checked');
    const earlySave = api.finishWelcome.mock.calls.length;
    await click('Save and continue');

    // Assert
    expect(initialLaunch).toBe('false');
    expect(initialChecks).toBe('false');
    expect(hidden).toBeNull();
    expect(checked).toBe('true');
    expect(earlySave).toBe(0);
    expect(api.finishWelcome).toHaveBeenCalledExactlyOnceWith(true, {
        launchAtLogin: false,
        checkUpdates: true,
    });
});

it.each(['escape', 'skip', 'close'])('discards unsaved choices on %s', async (exit) => {
    // Arrange
    await firstRun();
    await click(t.launchAtLogin);

    // Act
    if (exit === 'escape') await key(window, 'Escape');
    else await click(exit === 'skip' ? t.welcomeSkip : t.close);

    // Assert
    expect(api.finishWelcome).toHaveBeenCalledExactlyOnceWith(false, undefined);
});

it('does not prompt for consent again when replaying the tour in Russian', async () => {
    // Arrange
    const snap = snapshot();
    snap.settings = { ...snap.settings, language: 'ru', welcomeDone: true };
    const ru = dict('ru');
    await render(createElement(Welcome, { snap }));

    // Act
    await click(ru.welcomeStep(4, 4));
    const choices = document.querySelector('[role=switch]');
    await click(ru.welcomeDone);

    // Assert
    expect(choices).toBeNull();
    expect(api.finishWelcome).toHaveBeenCalledExactlyOnceWith(false, undefined);
});

it('reports a policy link failure and lets the user retry without submitting preferences', async () => {
    // Arrange
    api.openPrivacyPolicy.mockRejectedValueOnce(new Error('Browser unavailable'));
    await firstRun();

    // Act
    await click('Privacy policy on GitHub');
    const error = document.querySelector('[role=alert]')?.textContent;
    await click('Privacy policy on GitHub');

    // Assert
    expect(error).toBe('Browser unavailable');
    expect(api.openPrivacyPolicy).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role=alert]')).toBeNull();
    expect(api.finishWelcome).not.toHaveBeenCalled();
});

it('prevents a second save while pending and keeps the choices after failure', async () => {
    // Arrange
    const pending = Promise.withResolvers<void>();
    api.finishWelcome.mockReturnValueOnce(pending.promise);
    await firstRun();

    // Act
    await click(t.launchAtLogin);
    await click('Save and continue');
    await click('Save and continue');
    const pendingCalls = api.finishWelcome.mock.calls.length;
    await act(async () => pending.reject(new Error('Write failed')));
    const error = document.querySelector('[role=alert]')?.textContent;
    await click('Save and continue');

    // Assert
    expect(pendingCalls).toBe(1);
    expect(error).toBe('Write failed');
    expect(api.finishWelcome).toHaveBeenLastCalledWith(true, {
        launchAtLogin: true,
        checkUpdates: false,
    });
    expect(document.querySelector('[role=alert]')).toBeNull();
});
