import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

import {
    createElectronUpdaterInstaller,
    isInstalledWindowsCopy,
} from '../src/main/electronUpdaterDriver';

const fake = vi.hoisted(() => ({
    staging: { value: Promise.resolve('persistent-id') },
    rollout: Boolean,
}));

vi.mock('electron-updater', () => ({
    NsisUpdater: class {
        httpExecutor = { createRequest: vi.fn() };
        stagingUserIdPromise = fake.staging;
        on = vi.fn();
        off = vi.fn();
        checkForUpdates = vi.fn().mockResolvedValue(null);
        private state = fake;
        set isUserWithinRollout(check: typeof fake.rollout) {
            this.state.rollout = check;
        }
    },
}));

it('never enables the embedded installer without a pinned publisher', () => {
    expect(isInstalledWindowsCopy('win32', true, '/missing/widget.exe')).toBe(false);
    const installer = createElectronUpdaterInstaller();
    return expect(installer.verify(undefined)).rejects.toThrow('Missing signed installer');
});

it('replaces the persistent staging identifier and waits for full rollout', async () => {
    await expect(createElectronUpdaterInstaller().download('1.13.0')).rejects.toThrow();
    await expect(fake.staging.value).resolves.toBe('');
    expect(fake.rollout({})).toBe(true);
    expect(fake.rollout({ stagingPercentage: 10 })).toBe(false);
    expect(fake.rollout({ stagingPercentage: 100 })).toBe(true);
});

it('only uploads, attests and publishes the two channel files', () => {
    const workflow = readFileSync('.github/workflows/build.yml', 'utf8');
    expect(workflow).not.toContain('release/*.yml');
    expect(workflow).not.toContain('builder-debug.yml');
    for (const name of ['latest', 'arm64']) {
        expect(workflow.split('\n').filter((s) => s.trim() === `release/${name}.yml`)).toHaveLength(
            3,
        );
    }
});
