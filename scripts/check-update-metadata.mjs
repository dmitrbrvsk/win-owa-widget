// Validate the EXE selected by the updater. The ZIP can be first in latest.yml.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { parse } from 'yaml';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const yaml = (name) => parse(readFileSync(`release/${name}.yml`, 'utf8'));

async function verify(channel, suffix) {
    const config = yaml(`win${suffix}-unpacked/resources/app-update`);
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
    assert.equal(files[0].sha512, hash.digest('base64'), `Incorrect SHA-512 for ${name}`);
}

// CI jobs have one unpacked app each. A local dist build can check both at once.
const [arch, ...extra] = process.argv.slice(2);
assert(
    !extra.length && (arch === undefined || arch === 'x64' || arch === 'arm64'),
    'Usage: node scripts/check-update-metadata.mjs [x64|arm64]',
);
if (!arch || arch === 'x64') await verify('latest', '');
if (!arch || arch === 'arm64') await verify('arm64', '-arm64');
