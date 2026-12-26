import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import {
    createElectronUpdaterInstaller,
    isInstalledWindowsCopy,
} from '../src/main/electron-updater-driver';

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
    type Job = { steps: Array<{ name: string; run: string; with: Record<string, string> }> };
    type Matrix = { include: Array<{ name: string; file: string }> };
    const { jobs } = parse(workflow) as {
        jobs: { checks: { uses: string }; release: Job };
    };
    expect(jobs.checks.uses).toBe('./.github/workflows/checks.yml');
    const checks = readFileSync('.github/workflows/checks.yml', 'utf8');
    const { windows, 'prepare-release': prepare } = (
        parse(checks) as {
            jobs: { windows: { strategy: { matrix: Matrix } }; 'prepare-release': Job };
        }
    ).jobs;
    const { release } = jobs;
    const rows = windows.strategy.matrix.include;
    const uploads = (arch: string) =>
        rows
            .find((row) => row.name === arch)
            ?.file.trim()
            .split('\n');
    expect(uploads('portable')).toEqual(['release/OWA-Widget-*-portable-x64.zip']);
    for (const [arch, suffix, channel] of [
        ['x64', '', 'latest'],
        ['arm64', '-arm64', 'arm64'],
    ]) {
        const exe = `release/OWA-Widget-Setup-*${suffix}.exe`;
        expect(uploads(arch)).toEqual([exe, `${exe}.blockmap`, `release/${channel}.yml`]);
    }
    const assets = [
        prepare.steps.at(-1)?.with.path,
        release.steps.find((step) => step.name === 'Attest build provenance')?.with['subject-path'],
    ];
    for (const list of assets) {
        expect(
            list
                ?.trim()
                .split('\n')
                .filter((file) => file.endsWith('.yml')),
        ).toEqual(['release/latest.yml', 'release/arm64.yml']);
        expect(list).toContain('release/*.exe.blockmap');
    }
    for (const name of ['Create or resume draft', 'Replace assets with rollback']) {
        const script = release.steps.find((step) => step.name === name)?.run;
        expect(script?.match(/[\w*.-]+\.yml/g)).toEqual(['latest.yml', 'arm64.yml']);
        expect(script).toContain('*.exe.blockmap');
    }
});
