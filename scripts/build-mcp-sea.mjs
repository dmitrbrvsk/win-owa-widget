// Build the existing, bundled stdio adapter as an official Node Single Executable Application.
// The provided target must be the *same exact Node version* as the builder (checked by the
// Windows packaging script against the official archive's checksum).
import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Inspect the target, since the builder can also inject Windows executables on another OS.
async function isMachO(file) {
    const fd = await open(file, 'r');
    try {
        const header = Buffer.alloc(4);
        const { bytesRead } = await fd.read(header, 0, header.length, 0);
        return (
            bytesRead === header.length &&
            [
                0xfe_ed_fa_ce, 0xfe_ed_fa_cf, 0xce_fa_ed_fe, 0xcf_fa_ed_fe, 0xca_fe_ba_be,
                0xca_fe_ba_bf, 0xbe_ba_fe_ca, 0xbf_ba_fe_ca,
            ].includes(header.readUInt32BE())
        );
    } finally {
        await fd.close();
    }
}

const require = createRequire(import.meta.url);
const [target, destination, entry = 'dist/mcp/index.cjs'] = process.argv.slice(2);
if (!target || !destination || process.argv.length > 5)
    throw new Error('Usage: node scripts/build-mcp-sea.mjs <node executable> <output> [bundle]');
if (path.resolve(target) === path.resolve(destination))
    throw new Error('Never modify the original Node executable');
const pinnedNode = (await readFile(new URL('../.nvmrc', import.meta.url), 'utf8')).trim();
if (process.versions.node !== pinnedNode)
    throw new Error(`Use the pinned Node.js ${pinnedNode} runtime to build standalone MCP`);
const macTarget = await isMachO(target);
if (macTarget && process.platform !== 'darwin')
    throw new Error('A macOS SEA target must be signed on macOS');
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
    if (macTarget) execFileSync('codesign', ['--remove-signature', staged], { stdio: 'inherit' });
    execFileSync(
        process.execPath,
        [
            require.resolve('postject/dist/cli.js'),
            staged,
            'NODE_SEA_BLOB',
            blob,
            '--sentinel-fuse',
            'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
            ...(macTarget ? ['--macho-segment-name', 'NODE_SEA'] : []),
        ],
        { stdio: 'inherit' },
    );
    if (macTarget) execFileSync('codesign', ['--sign', '-', staged], { stdio: 'inherit' });
    await mkdir(path.dirname(path.resolve(destination)), { recursive: true });
    await copyFile(staged, destination);
    if (process.platform !== 'win32') await chmod(destination, 0o755);
} finally {
    await rm(work, { recursive: true, force: true });
}
