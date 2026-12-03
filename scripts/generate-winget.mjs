// Generate version-specific WinGet manifests from the exact NSIS installers that will be published.
// No downloads, no publication credentials, no template placeholders.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ID = 'DmitrBrvsk.OWAWidget';
const REPO = 'https://github.com/dmitrbrvsk/win-owa-widget';
const SCHEMA = '1.6.0';
// This is the existing Electron Builder NSIS uninstall registry key derived from appId.
// Keep stable across upgrades and architectures; do not change the application's identity.
const PRODUCT_CODE = '5dc52b27-c21f-5d66-bc27-21349f27a743';

const [directory = 'release'] = process.argv.slice(2);
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version))
    throw new Error('WinGet manifests require a stable x.y.z release version');

async function installer(arch, filename) {
    const file = path.join(directory, filename);
    if (!(await stat(file)).isFile()) throw new Error(`Missing installer: ${filename}`);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return `  - Architecture: ${arch}
    InstallerUrl: ${REPO}/releases/download/v${version}/${filename}
    InstallerSha256: ${hash.digest('hex').toUpperCase()}`;
}

const installers = await Promise.all([
    installer('x64', `OWA-Widget-Setup-${version}.exe`),
    installer('arm64', `OWA-Widget-Setup-${version}-arm64.exe`),
]);
const common = `PackageIdentifier: ${ID}\nPackageVersion: ${version}\n`;
const manifest = (type, body) =>
    `# Generated from the release installers. Do not edit hashes.
# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${SCHEMA}.schema.json
${common}${body}\nManifestType: ${type}
ManifestVersion: ${SCHEMA}\n`;
const output = path.join(directory, 'winget', 'manifests', 'd', 'DmitrBrvsk', 'OWAWidget', version);
await mkdir(output, { recursive: true });
await Promise.all([
    writeFile(path.join(output, `${ID}.yaml`), manifest('version', 'DefaultLocale: en-US')),
    writeFile(
        path.join(output, `${ID}.installer.yaml`),
        manifest(
            'installer',
            `InstallerType: nullsoft
Scope: user
UpgradeBehavior: install
InstallModes:
  - interactive
  - silent
  - silentWithProgress
InstallerSwitches:
  Silent: /S
  SilentWithProgress: /S
ProductCode: ${PRODUCT_CODE}
AppsAndFeaturesEntries:
  - DisplayName: OWA Widget ${version}
    Publisher: Dmitry Borovskiy
    ProductCode: ${PRODUCT_CODE}
Installers:
${installers.join('\n')}`,
        ),
    ),
    writeFile(
        path.join(output, `${ID}.locale.en-US.yaml`),
        manifest(
            'defaultLocale',
            `PackageLocale: en-US
Publisher: Dmitry Borovskiy
PublisherUrl: https://github.com/dmitrbrvsk
PublisherSupportUrl: ${REPO}/issues
PackageName: OWA Widget
PackageUrl: ${REPO}
License: MIT
LicenseUrl: ${REPO}/blob/v${version}/LICENSE
ShortDescription: Exchange and OWA calendar widget for the Windows notification area.
Tags:
  - calendar
  - exchange
  - meetings
  - outlook
  - productivity
ReleaseNotesUrl: ${REPO}/releases/tag/v${version}`,
        ),
    ),
]);
process.stdout.write(`${output}\n`);
