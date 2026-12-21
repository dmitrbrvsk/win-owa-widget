// Validate version-specific notes before a build, or print them for the release artifact.
import { closeSync, constants, fstatSync, openSync, readdirSync, readFileSync } from 'node:fs';

const versionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function readNotes(version) {
    const relative = `docs/releases/v${version}.md`;
    let notes;
    try {
        const file = new URL(`../${relative}`, import.meta.url);
        // Linux validation rejects symlinks at open time. Inspect and read the same handle.
        const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = constants;
        const fd = openSync(file, O_RDONLY + O_NOFOLLOW + O_NONBLOCK);
        try {
            if (!fstatSync(fd).isFile()) throw new Error(`${relative} must be a regular file`);
            notes = readFileSync(fd, 'utf8');
        } finally {
            closeSync(fd);
        }
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw new Error(`Missing ${relative}: add the changes for this version before publishing`, {
            cause: error,
        });
    }
    if (!/^## (Что изменилось|Что вошло в релиз)\s*$/m.test(notes) || !/^- /m.test(notes)) {
        throw new Error(`${relative} must describe the changes in a heading and a bullet list`);
    }
    if (/\b(TODO|TBD)\b|<версия>/.test(notes)) {
        throw new Error(`${relative} still contains template placeholders`);
    }
    if (notes.length > 125_000)
        throw new Error(`${relative} exceeds the GitHub release body limit`);
    return notes;
}

try {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length === 1 && !['--check', '--check-all'].includes(args[0]))) {
        throw new Error('Usage: node scripts/release-notes.mjs [--check|--check-all]');
    }
    const { version } = JSON.parse(
        readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    );
    if (typeof version !== 'string' || !versionPattern.test(version)) {
        throw new Error('package.json must contain a valid release version');
    }
    const notes = readNotes(version);
    if (args[0] === '--check-all') {
        for (const name of readdirSync(new URL('../docs/releases/', import.meta.url))) {
            if (!name.startsWith('v') || !name.endsWith('.md')) continue;
            if (name.endsWith('.en.md')) continue;
            const candidate = name.slice(1, -3);
            if (versionPattern.test(candidate) && candidate !== version) readNotes(candidate);
        }
    }
    process.stdout.write(args.length ? `Release notes ready: v${version}\n` : notes);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
