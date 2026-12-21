// Bundle a separate Electron entry. The simulated installer never ships with the app.
import electron from 'electron';
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

const interactive = process.argv.includes('--interactive');
const dir = mkdtempSync(nodePath.join(tmpdir(), 'owa-updates-'));
try {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
    const main = 'main/index.cjs';
    writeFileSync(
        nodePath.join(dir, 'package.json'),
        JSON.stringify({ name: 'owa-updates-demo', version, main }),
    );
    for (const part of ['renderer', 'preload']) {
        cpSync(nodePath.join('dist', part), nodePath.join(dir, part), { recursive: true });
    }
    await build({
        entryPoints: ['test/electronUpdates.ts'],
        platform: 'node',
        bundle: true,
        external: ['electron'],
        define: { OWA_UPDATE_PUBLISHER: '""' },
        outfile: nodePath.join(dir, main),
    });
    const args = [`--user-data-dir=${nodePath.join(dir, 'profile')}`, dir, '--demo'];
    if (interactive) args.push('--interactive');
    execFileSync(electron, args, {
        stdio: 'inherit',
        timeout: interactive ? 0 : 60_000,
        env: { ...process.env, OWA_SMOKE_SHOT: '', VITE_DEV_URL: '' },
    });
    if (!interactive && !existsSync(nodePath.join(dir, 'passed')))
        throw new Error('Update UI test did not finish');
} finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
