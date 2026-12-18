// Windows release smoke: verify the target architectures and initialize the actual x64 executable
// via stdio without Node on PATH, an Exchange account, or a running widget.
import { spawnSync } from 'node:child_process';
import { open, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const [x64, arm64] = process.argv.slice(2);
if (!x64 || !arm64) throw new Error('Expected x64 and ARM64 executable paths');

async function checkMachine(file, expected) {
    const fd = await open(file, 'r');
    try {
        const header = Buffer.alloc(64);
        if (
            (await fd.read(header, 0, 64, 0)).bytesRead !== 64 ||
            header.toString('ascii', 0, 2) !== 'MZ'
        )
            throw new Error('Expected a Windows executable');
        const pe = Buffer.alloc(6);
        if (
            (await fd.read(pe, 0, 6, header.readUInt32LE(60))).bytesRead !== 6 ||
            pe.readUInt32LE() !== 0x45_50 ||
            pe.readUInt16LE(4) !== expected
        )
            throw new Error('Unexpected executable architecture');
    } finally {
        await fd.close();
    }
    await readFile(path.join(path.dirname(file), 'NODE-LICENSE.txt'));
}
await Promise.all([checkMachine(x64, 0x86_64), checkMachine(arm64, 0xaa_64)]);
const args = ['--connection-file', path.join(tmpdir(), 'owa-mcp-smoke-no-profile.json')];
const input = `${JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'smoke', version: '1' },
    },
})}\n`;
// Node's bundled CLI must ignore NODE_OPTIONS and have no dependency on a separate runtime.
const result = spawnSync(path.resolve(x64), args, {
    input,
    encoding: 'utf8',
    timeout: 10_000,
    env: { ...process.env, PATH: '', NODE_OPTIONS: '--invalid-owa-smoke-option' },
});
if (result.error || result.status !== 0 || result.stderr)
    throw new Error('Standalone stdio startup failed');
const responses = result.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
if (responses.every((response) => response.id !== 1 || !response.result?.serverInfo?.name))
    throw new Error('Standalone MCP returned no initialization response');
