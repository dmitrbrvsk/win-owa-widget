import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { bundledModules, notices } from '../third-party-notices.mjs';

function fixture(t, name = '@scope/example', version = '1.0.0', license = 'MIT') {
    const root = mkdtempSync(path.join(tmpdir(), 'owa notice '));
    t.after(() => rmSync(root, { force: true, recursive: true }));
    const dir = path.join(root, 'node_modules/outer/node_modules', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version, license }));
    writeFileSync(path.join(dir, 'LICENSE.md'), 'License text\r\nline two');
    writeFileSync(path.join(dir, 'NOTICE'), 'Original notice');
    return { dir, id: path.join(dir, 'index.js') };
}

test('reads emitted esbuild inputs and lazy renderer chunks, excluding unused code', () => {
    const inputs = { main: { bytesInOutput: 1 }, unused: { bytesInOutput: 0 } };
    const modules = { lazy: { renderedLength: 2 }, removed: { renderedLength: 0 } };
    assert.deepEqual(
        bundledModules({ outputs: { app: { inputs } } }, [
            { type: 'asset' },
            { type: 'chunk', modules },
        ]),
        ['main', 'lazy'],
    );
});

test('handles scoped, nested, virtual and Windows paths, preserving versions and notices', (t) => {
    const a = fixture(t);
    const b = fixture(t, '@scope/example', '2.0.0');
    const result = notices({
        Widget: [b.id, a.id, a.id],
        MCP: [`\0${a.id.replaceAll('/', '\\')}?commonjs-proxy`],
    });
    assert.match(result, /MCP, Widget \/ @scope\/example 1\.0\.0/);
    assert.match(result, /License text\nline two/);
    assert.equal(result.split('Original notice').length, 3);
    assert.equal(result, notices({ MCP: [a.id], Widget: [a.id, b.id] }));
    assert.ok(!result.includes(a.dir));
});

test('rejects unknown licenses, missing text, empty licenses and conflicting copies', (t) => {
    const a = fixture(t);
    const b = fixture(t);
    const unknown = fixture(t, 'unknown', '1.0.0', 'UNLICENSED');
    assert.throws(() => notices({ Widget: [unknown.id] }), /Review license/);
    const license = path.join(b.dir, 'LICENSE.md');
    writeFileSync(license, 'Changed terms');
    assert.throws(() => notices({ Widget: [a.id, b.id] }), /Conflicting/);
    writeFileSync(license, ' '.repeat(3));
    assert.throws(() => notices({ Widget: [b.id] }), /Empty/);
    rmSync(license);
    assert.throws(() => notices({ Widget: [b.id] }), /Missing license/);
    assert.throws(() => notices({ Widget: ['src/main.ts'] }), /No bundled/);
});

test('the checked-in notices cover the updater, renderer, transitive XML parser and MCP', () => {
    const text = readFileSync('THIRD_PARTY_NOTICES.txt', 'utf8');
    for (const name of [
        'electron-updater',
        'sax',
        'parse5',
        'entities',
        'react',
        'react-dom',
        'scheduler',
    ]) {
        assert.ok(text.includes(`Widget / ${name} `), name);
    }
    for (const name of [
        '@modelcontextprotocol/core',
        '@modelcontextprotocol/server',
        '@opentelemetry/api',
        'zod',
    ]) {
        assert.ok(text.includes(`MCP / ${name} `), name);
    }
    assert.ok(text.includes('https://blueoakcouncil.org/license/1.0.0'));
});
