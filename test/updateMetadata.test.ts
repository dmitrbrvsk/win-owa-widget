import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

let root: string;
function write(path: string, data: string) {
    const file = nodePath.join(root, path);
    mkdirSync(nodePath.dirname(file), { recursive: true });
    writeFileSync(file, data);
}
const config = 'provider: github\nowner: dmitrbrvsk\nrepo: win-owa-widget\n';
const version = '1.2.3';
const arm = 'OWA-Widget-Setup-1.2.3-arm64.exe';
beforeEach(() => {
    root = mkdtempSync(nodePath.join(tmpdir(), 'owa-metadata-'));
    write('package.json', JSON.stringify({ version }));
    for (const suffix of ['', '-arm64']) {
        const name = `OWA-Widget-Setup-${version}${suffix}.exe`;
        const sha512 = createHash('sha512').update(name).digest('base64');
        write(`release/${name}`, name);
        write(`release/${name}.blockmap`, 'map');
        write(
            `release/win${suffix}-unpacked/resources/app-update.yml`,
            `${config}publisherName: [Example]\n${suffix ? 'channel: arm64\n' : ''}`,
        );
        write(
            `release/${suffix ? 'arm64' : 'latest'}.yml`,
            JSON.stringify({
                version,
                files: [
                    { url: 'portable.zip', sha512: 'unrelated' },
                    { url: name, sha512 },
                ],
            }),
        );
    }
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
function verify(...targets: string[]) {
    execFileSync(
        process.execPath,
        [nodePath.resolve('scripts/check-update-metadata.mjs'), ...targets],
        {
            cwd: root,
            env: { ...process.env, OWA_UPDATE_PUBLISHER: 'CN=Example' },
            stdio: 'pipe',
        },
    );
}
it.each([
    ['x64', 'arm64', 'arm64.yml'],
    ['arm64', 'x64', 'latest.yml'],
])('validates %s separately from the other installer job', (arch, other, channel) => {
    rmSync(nodePath.join(root, 'release', channel));
    expect(() => verify(arch)).not.toThrow();
    expect(() => verify(other)).toThrow();
    expect(() => verify('portable')).toThrow(/Usage/);
});
it('checks the installer when a ZIP is listed first', () => expect(verify).not.toThrow());
it.each([
    ['OWA-Widget-Setup-1.2.3.exe', 'changed', 'Incorrect SHA-512'],
    [arm, 'changed', 'Incorrect SHA-512'],
    [`${arm}.blockmap`, '', 'Empty blockmap'],
    [
        'arm64.yml',
        `version: ${version}\nfiles: [{url: OWA-Widget-Setup-1.2.3.exe}]`,
        'Unexpected installer',
    ],
    ['win-unpacked/resources/app-update.yml', `${config}publisherName: []`, 'publisherName'],
    [
        'win-arm64-unpacked/resources/app-update.yml',
        `${config}channel: arm64\npublisherName: "   "`,
        'publisherName',
    ],
])('rejects invalid update metadata or assets for %s', (path, value, error) => {
    write(`release/${path}`, value);
    expect(verify).toThrow(error);
});
it.each([false, true])(
    'pins a local publisher only with a signing configuration (configured %s)',
    (configured) => {
        const subject = 'CN=Local update fixture';
        const out = nodePath.join(root, 'dist');
        execFileSync(process.execPath, ['scripts/build-main.mjs', `--outdir=${out}`], {
            stdio: 'pipe',
            env: {
                ...process.env,
                GITHUB_ACTIONS: '',
                OWA_UPDATE_PUBLISHER: subject,
                WIN_CSC_LINK: configured ? 'fixture.pfx' : '',
            },
        });
        expect(readFileSync(nodePath.join(out, 'main/index.js'), 'utf8').includes(subject)).toBe(
            configured,
        );
    },
);
