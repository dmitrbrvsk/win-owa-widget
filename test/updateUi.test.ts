// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { UpdateCheck, UpdateNoticeBanner } from '../src/renderer/UpdateCheck';
import { mockUpdatesApi } from '../src/renderer/updatesMock';
import { dict } from '../src/shared/i18n';
import { UPDATE_FAILURES, type UpdateNoticeState } from '../src/shared/updateNotice';

const api = vi.hoisted(() => ({
    downloadUpdate: vi.fn(),
    installUpdate: vi.fn(),
    openUpdatePage: vi.fn(),
    checkForUpdates: vi.fn(),
    deferUpdate: vi.fn(),
}));
vi.mock('../src/renderer/api', () => ({ api }));
const roots: Array<ReturnType<typeof createRoot>> = [];
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const makeRoot = () => {
    for (const fn of Object.values(api)) fn.mockResolvedValue(undefined);
    const div = document.createElement('div');
    document.body.append(div);
    const root = createRoot(div);
    roots.push(root);
    const render = async (notice: UpdateNoticeState, popup = false, lang: 'ru' | 'en' = 'en') => {
        const t = dict(lang);
        await act(async () =>
            root.render(
                popup
                    ? createElement(UpdateNoticeBanner, { t, notice, onError: () => {} })
                    : createElement(UpdateCheck, { t, version: '1.12.0', notice }),
            ),
        );
    };
    const labels = () => Array.from(div.querySelectorAll('button'), (b) => b.textContent);
    const click = async (name: string) => {
        const button = Array.from(div.querySelectorAll('button')).find(
            (b) => b.textContent === name,
        );
        if (!button) throw new Error(`Missing ${name} from ${labels().join(', ')}`);
        await act(async () => {
            button.click();
        });
    };
    return { render, div, labels, click };
};
const version = '1.13.0';
const signed = { enabled: true, availableVersion: version, canInstall: true };
afterEach(async () => {
    await act(async () => {
        for (const root of roots.splice(0)) root.unmount();
    });
    vi.resetAllMocks();
    document.body.replaceChildren();
});
it.each(['en', 'ru'] as const)(
    'shows download progress, manual fallback and install in %s',
    async (lang) => {
        const t = dict(lang);
        const ui = makeRoot();
        await ui.render(signed, false, lang);
        expect(ui.labels()).toContain(t.updatesDownload);
        await ui.click(t.updatesDownloadNow);
        expect(api.downloadUpdate).toHaveBeenCalledWith(version);
        await ui.render(
            { ...signed, install: { phase: 'downloading', version, percent: 45 } },
            false,
            lang,
        );
        expect(ui.div.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe(
            '45',
        );
        expect(ui.labels()).not.toContain(t.updatesInstallNow);
        await ui.render(
            { ...signed, install: { phase: 'downloaded', version, percent: 100 } },
            false,
            lang,
        );
        await ui.click(t.updatesInstallNow);
        expect(api.installUpdate).toHaveBeenCalledWith(version);
    },
);
it('uses only GitHub for unsigned copies', async () => {
    const ui = makeRoot();
    await ui.render({ ...signed, canInstall: false });
    expect(ui.labels()).not.toContain('Download update');
    await ui.click('Update');
    expect(api.openUpdatePage).toHaveBeenCalledWith(version);
    expect(api.downloadUpdate).not.toHaveBeenCalled();
});
it('restores a manually downloaded version with disabled notifications', async () => {
    const ui = makeRoot();
    await ui.render({
        enabled: false,
        canInstall: true,
        manualVersion: version,
        install: { phase: 'downloaded', version, percent: 100 },
    });
    expect(ui.labels()).toContain('Install and restart');
});
const ready = { ...signed, install: { phase: 'downloaded', version, percent: 100 } } as const;
const failed = { ...signed, install: { phase: 'signature', version, percent: 100 } } as const;

it.each([true, false])(
    'does not install a previously downloaded version after the offer changes (popup %s)',
    async (popup) => {
        const ui = makeRoot();
        await ui.render(ready, popup);
        const next = '1.13.1';
        await ui.render({ ...ready, availableVersion: next }, popup);
        expect(ui.labels()).not.toContain('Install and restart');
        await ui.click('Download update');
        expect(api.downloadUpdate).toHaveBeenCalledWith(next);
        expect(api.installUpdate).not.toHaveBeenCalled();
    },
);

it.each([true, false])(
    'prevents a second install request until the prompt closes and allows retry (popup %s)',
    async (popup) => {
        const ui = makeRoot();
        const prompt = Promise.withResolvers<void>();
        api.installUpdate.mockReturnValueOnce(prompt.promise);
        await ui.render(ready, popup);
        await ui.click('Install and restart');
        await ui.click('Install and restart');
        expect(api.installUpdate).toHaveBeenCalledTimes(1);
        await act(async () => {
            prompt.resolve();
        });
        await ui.click('Install and restart');
        expect(api.installUpdate).toHaveBeenCalledTimes(2);
    },
);

it('offers a fresh check instead of a stale retry when a release changes', async () => {
    const ui = makeRoot();
    api.downloadUpdate.mockRejectedValueOnce(new Error(dict('en').updatesChanged));
    await ui.render(signed);
    await ui.click('Download update');
    await ui.render({ enabled: true, canInstall: true });
    expect(ui.labels()).not.toContain('Download update');
    expect(ui.labels()).toContain('Check for updates');
    expect(ui.div.textContent).toContain(dict('en').updatesChanged);
});

it.each([true, false])(
    'clears errors after retrying from the other window (popup first %s)',
    async (popupFirst) => {
        const first = makeRoot();
        const second = makeRoot();
        api.installUpdate.mockRejectedValueOnce(new Error(UPDATE_FAILURES.signature));
        await first.render(ready, popupFirst);
        await first.click('Install and restart');
        await first.render(failed, popupFirst);
        expect(first.div.querySelector('[role=alert]')?.textContent).toBe(
            'Could not verify the update signature',
        );
        await second.render(failed, !popupFirst);
        await second.click('Download update');
        await first.render(ready, popupFirst);
        expect(first.labels()).toContain('Install and restart');
        expect(first.div.querySelector('[role=alert]')).toBeNull();
    },
);

it.each([
    ['en', 'signature', 'updatesSignatureFailed'],
    ['ru', 'signature', 'updatesSignatureFailed'],
    ['en', 'replaced', 'updatesReplaced'],
    ['ru', 'replaced', 'updatesReplaced'],
    ['en', 'error', 'updatesDownloadFailed'],
    ['ru', 'error', 'updatesDownloadFailed'],
] as const)('reports a single %s error for %s', async (lang, phase, key) => {
    const t = dict(lang);
    const label = t[key];
    const ui = makeRoot();
    const action = phase === 'error' ? api.downloadUpdate : api.installUpdate;
    action.mockRejectedValueOnce(
        new Error(`Error invoking remote method 'owa:update': Error: ${UPDATE_FAILURES[phase]}`),
    );
    await ui.render(phase === 'error' ? signed : ready, false, lang);
    await ui.click(phase === 'error' ? t.updatesDownloadNow : t.updatesInstallNow);
    await ui.render({ ...signed, install: { phase, version, percent: 0 } }, false, lang);
    const alerts = Array.from(ui.div.querySelectorAll('[role=alert]'), (el) => el.textContent);
    expect(alerts).toEqual([label]);
});
it.each([true, false])(
    'does not restore an outdated result after dismissing an offer (skip %s)',
    async (skip) => {
        const settings = makeRoot();
        const idle = { enabled: true, canInstall: true };
        await settings.render(idle);
        api.checkForUpdates.mockResolvedValueOnce({
            currentVersion: '1.12.0',
            latestVersion: '1.12.0',
            status: 'current',
        });
        await settings.click('Check for updates');
        expect(settings.div.textContent).toContain('up to date');
        await settings.render(signed);
        await settings.click(skip ? 'Skip version' : 'Later');
        expect(api.deferUpdate).toHaveBeenCalledWith(version, skip);
        await settings.render(idle);
        expect(settings.div.textContent).not.toContain('up to date');
    },
);
it('the same settings window clears a transient error on a successful retry', async () => {
    const settings = makeRoot();
    api.installUpdate.mockRejectedValueOnce(new Error(UPDATE_FAILURES.signature));
    await settings.render(ready);
    await settings.click('Install and restart');
    await settings.render(failed);
    await settings.click('Download update');
    await settings.render(ready);
    expect(settings.labels()).toContain('Install and restart');
    expect(settings.div.querySelector('[role=alert]')).toBeNull();
});

it('keeps the demo download in Settings until explicitly deferred', async () => {
    let state: UpdateNoticeState = signed;
    const demo = mockUpdatesApi({
        version: () => '1.12.0',
        notice: () => state,
        update: (next) => {
            state = next;
        },
    });
    await demo.downloadUpdate(version);
    await demo.setUpdateNotifications(false);
    expect(state.manualVersion).toBe(version);
    expect(state.install?.phase).toBe('downloaded');
    await demo.installUpdate(version);
    await demo.setUpdateNotifications(true);
    await demo.deferUpdate(version, true);
    expect(state.availableVersion).toBeUndefined();
    await expect(demo.downloadUpdate(version)).rejects.toThrow();
    await demo.checkForUpdates();
    expect(state.manualVersion).toBe(version);
});

it('can report a new manual result before the old offer disappears from the snapshot', async () => {
    const ui = makeRoot();
    await ui.render(signed);
    api.checkForUpdates.mockResolvedValueOnce({
        currentVersion: '1.12.0',
        latestVersion: '1.12.0',
        status: 'current',
    });
    await ui.click('Check for updates');
    await ui.render({ enabled: true, canInstall: true });
    expect(ui.div.textContent).toContain('up to date');
});
