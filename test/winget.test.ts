import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

let directory: string;
const id = 'DmitrBrvsk.OWAWidget';
const manifestDir = () =>
    nodePath.join(directory, 'winget/manifests/d/DmitrBrvsk/OWAWidget', version);
const generate = () =>
    execFileSync(process.execPath, ['scripts/generate-winget.mjs', directory], {
        encoding: 'utf8',
        stdio: 'pipe',
    });
const file = (suffix: string) => readFileSync(nodePath.join(manifestDir(), id + suffix), 'utf8');

beforeEach(() => {
    directory = mkdtempSync(nodePath.join(tmpdir(), 'owa-winget-'));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

it.skipIf(!/^\d+\.\d+\.\d+$/.test(version))(
    'produces version, locale and installer manifests with the exact release URLs and SHA256 digests',
    () => {
        const x64 = `OWA-Widget-Setup-${version}.exe`;
        const arm64 = `OWA-Widget-Setup-${version}-arm64.exe`;
        writeFileSync(nodePath.join(directory, x64), 'x64 fixture');
        writeFileSync(nodePath.join(directory, arm64), 'arm64 fixture');
        expect(generate().trim()).toBe(manifestDir());
        for (const suffix of ['.yaml', '.installer.yaml', '.locale.en-US.yaml']) {
            expect(file(suffix)).toContain(
                `PackageIdentifier: ${id}\nPackageVersion: ${version}\n`,
            );
        }
        expect(file('.yaml')).toContain('ManifestType: version');
        expect(file('.locale.en-US.yaml')).toContain('ManifestType: defaultLocale');
        const installer = file('.installer.yaml');
        expect(installer).toContain('InstallerType: nullsoft');
        expect(installer).toContain('UpgradeBehavior: install');
        expect(installer).toContain('Scope: user');
        expect(installer).toContain('ProductCode: 5dc52b27-c21f-5d66-bc27-21349f27a743');
        for (const [arch, name, data] of [
            ['x64', x64, 'x64 fixture'],
            ['arm64', arm64, 'arm64 fixture'],
        ]) {
            const hash = createHash('sha256').update(data).digest('hex').toUpperCase();
            expect(installer).toContain(
                `Architecture: ${arch}\n    InstallerUrl: https://github.com/dmitrbrvsk/win-owa-widget/releases/download/v${version}/${name}\n    InstallerSha256: ${hash}`,
            );
        }
        writeFileSync(nodePath.join(directory, x64), 'replacement');
        generate();
        expect(file('.installer.yaml')).toContain(
            createHash('sha256').update('replacement').digest('hex').toUpperCase(),
        );
    },
);
it.skipIf(!/^\d+\.\d+\.\d+$/.test(version))(
    'refuses to generate a manifest without both installers',
    () => {
        writeFileSync(nodePath.join(directory, `OWA-Widget-Setup-${version}.exe`), 'x64 fixture');
        expect(generate).toThrow();
    },
);
