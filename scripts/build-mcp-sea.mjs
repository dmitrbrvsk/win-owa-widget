// Build the existing, bundled stdio adapter as an official Node Single Executable Application.
// The provided target must be the *same exact Node version* as the builder (checked by the
// Windows packaging script against the official archive's checksum).
import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const [target, destination, entry = 'dist/mcp/index.cjs'] = process.argv.slice(2);
if (!target || !destination || process.argv.length > 5)
    throw new Error('Usage: node scripts/build-mcp-sea.mjs <node executable> <output> [bundle]');
if (path.resolve(target) === path.resolve(destination))
    throw new Error('Never modify the original Node executable');
const [major, minor] = process.versions.node.split('.').map(Number);
if (major !== 24 || minor < 22) throw new Error('Node 24.22+ is required');
const work = await mkdtemp(path.join(tmpdir(), 'owa-sea-'));
const config = path.join(work, 'sea.json');
const blob = path.join(work, 'sea.blob');
const staged = path.join(work, process.platform === 'win32' ? 'mcp.exe' : 'mcp');
try {
    await writeFile(
        config,
        JSON.stringify({
            main: path.resolve(entry),
            output: blob,
            disableExperimentalSEAWarning: true,
            useSnapshot: false,
            useCodeCache: false,
            // Prevent a client environment from changing the bundled runtime's execution arguments.
            execArgvExtension: 'none',
        }),
    );
    execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });
    await copyFile(target, staged);
    execFileSync(
        process.execPath,
        [
            require.resolve('postject/dist/cli.js'),
            staged,
            'NODE_SEA_BLOB',
            blob,
            '--sentinel-fuse',
            'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
        ],
        { stdio: 'inherit' },
    );
    await mkdir(path.dirname(path.resolve(destination)), { recursive: true });
    await copyFile(staged, destination);
    if (process.platform !== 'win32') await chmod(destination, 0o755);
} finally {
    await rm(work, { recursive: true, force: true });
}
