// Validate the EXE selected by the updater. The ZIP can be first in latest.yml.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parse, stringify } from 'yaml';

const { name: packageName, version } = JSON.parse(readFileSync('package.json', 'utf8'));
const yaml = (name) => parse(readFileSync(`release/${name}.yml`, 'utf8'));

function verifyConfig(config, channel, suffix) {
    assert.equal(config.provider, 'github');
    assert.equal(config.owner, 'dmitrbrvsk');
    assert.equal(config.repo, 'win-owa-widget');
    assert.equal(config.channel, suffix ? channel : undefined);
    if (process.env.OWA_UPDATE_PUBLISHER?.trim()) {
        const names = [config.publisherName].flat();
        assert(
            names.length && names.every((name) => typeof name === 'string' && name.trim()),
            `Missing ${channel} publisherName`,
        );
    }
}

function configureSignedApp(arch, channel, suffix) {
    // --dir has no NSIS target, and --prepackaged skips electron-builder's afterPack hook.
    const publisher = process.env.OWA_UPDATE_PUBLISHER?.trim();
    assert(publisher, 'Missing SignPath publisher');
    const config = {
        ...parse(readFileSync('electron-builder.yml', 'utf8')).publish,
        ...(suffix ? parse(readFileSync('electron-builder.arm64.yml', 'utf8')).publish : {}),
        updaterCacheDirName: `${packageName}-updater`,
        publisherName: [publisher],
    };
    const file = `apps/unpacked-${arch}/resources/app-update.yml`;
    writeFileSync(file, stringify(config));
    const saved = parse(readFileSync(file, 'utf8'));
    verifyConfig(saved, channel, suffix);
    assert.deepEqual(saved.publisherName, [publisher]);
}

async function verify(channel, suffix, signed = false) {
    if (!signed) verifyConfig(yaml(`win${suffix}-unpacked/resources/app-update`), channel, suffix);
    const metadata = yaml(channel);
    assert.equal(metadata.version, version);
    const name = `OWA-Widget-Setup-${version}${suffix}.exe`;
    const files = metadata.files.filter(({ url }) => !/^[\w.-]+\.zip$/i.test(url));
    assert.deepEqual(
        files.map(({ url }) => url),
        [name],
        `Unexpected installer in ${channel}.yml`,
    );
    const path = `release/${name}`;
    const map = statSync(`${path}.blockmap`);
    assert(map.isFile() && map.size > 0, `Empty blockmap for ${name}`);
    const hash = createHash('sha512');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    const sha512 = hash.digest('base64');
    assert.equal(files[0].sha512, sha512, `Incorrect SHA-512 for ${name}`);
    if (signed) {
        assert.equal(metadata.path, name);
        assert.equal(metadata.sha512, sha512);
        assert.deepEqual(metadata.files, [{ url: name, sha512, size: statSync(path).size }]);
    }
}

async function finishSigned(channel, suffix) {
    // Use the external gzip map from the locked electron-builder dependency, never append to a signed PE.
    const fromBuilder = createRequire(import.meta.resolve('electron-builder'));
    const { buildBlockMap } = fromBuilder('app-builder-lib/out/targets/blockmap/blockmap.js');
    const url = `OWA-Widget-Setup-${version}${suffix}.exe`;
    const file = `release/${url}`;
    const { size, sha512 } = await buildBlockMap(file, 'gzip', `${file}.blockmap`);
    const info = {
        version,
        files: [{ url, sha512, size }],
        path: url,
        sha512,
        releaseDate: new Date().toISOString(),
    };
    writeFileSync(`release/${channel}.yml`, stringify(info, { lineWidth: 0 }));
    await verify(channel, suffix, true);
}

// CI jobs have one unpacked app each. A local dist build can check both at once.
const [arch, ...extra] = process.argv.slice(2);
assert(!extra.length);
if (arch === '--configure-signed') {
    configureSignedApp('x64', 'latest', '');
    configureSignedApp('arm64', 'arm64', '-arm64');
} else if (arch === '--finish-signed') {
    await finishSigned('latest', '');
    await finishSigned('arm64', '-arm64');
} else {
    assert(!arch || arch === 'x64' || arch === 'arm64', 'Unexpected update target');
    if (!arch || arch === 'x64') await verify('latest', '');
    if (!arch || arch === 'arm64') await verify('arm64', '-arm64');
}
