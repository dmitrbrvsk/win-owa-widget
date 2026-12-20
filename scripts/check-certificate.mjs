// Run the real Chromium certificate verifier with an ephemeral profile and loopback TLS servers.
import electron from 'electron';
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

const dir = mkdtempSync(nodePath.join(tmpdir(), 'owa-tls-'));
try {
    const outfile = nodePath.join(dir, 'check.cjs');
    await build({
        entryPoints: ['test/electronCertificate.ts'],
        platform: 'node',
        bundle: true,
        external: ['electron'],
        outfile,
    });
    for (const name of ['localhost', 'alternate'])
        execFileSync(
            'openssl',
            [
                'req',
                '-x509',
                '-newkey',
                'rsa:2048',
                '-nodes',
                '-days',
                '1',
                '-subj',
                `/CN=${name}`,
                '-addext',
                'subjectAltName=IP:127.0.0.1',
                '-keyout',
                `${name}.key.pem`,
                '-out',
                `${name}.cert.pem`,
            ],
            { cwd: dir, timeout: 30_000 },
        );
    execFileSync(electron, [`--user-data-dir=${nodePath.join(dir, 'profile')}`, outfile], {
        cwd: dir,
        stdio: 'inherit',
        timeout: 60_000,
    });
} finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
