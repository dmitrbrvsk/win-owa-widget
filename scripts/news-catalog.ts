import { readdirSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import {
    compareVersions,
    type NewsBlock,
    type NewsEntry,
    releaseVersion,
} from '../src/shared/whatsNew';

function section(text: string, heading: RegExp) {
    const lines = text.split(/\r?\n/);
    const start = lines.findIndex((line) => heading.test(line.trim()));
    if (start === -1) return [];
    const blocks: NewsBlock[] = [];
    let current: NewsBlock | undefined;
    for (const raw of lines.slice(start + 1)) {
        const line = raw.trim();
        if (/^(?:#{1,2}\s|<)/.test(line)) break;
        // Recent notes put the download metadata footer just before <details>.
        if (line.includes('`.yml`') && line.includes('`.blockmap`') && !line.startsWith('- ')) {
            current = undefined;
            continue;
        }
        if (!line || /^\[[^\]]+\]\([^)]+\)$/.test(line)) {
            current = undefined;
        } else if (/^#{3,6}\s/.test(line)) {
            blocks.push({ kind: 'heading', text: line.replace(/^#+\s+/, '') });
            current = undefined;
        } else if (line.startsWith('- ')) {
            current = { kind: 'item', text: line.slice(2).trim() };
            blocks.push(current);
        } else if (current && !/^\d+\.\s/.test(line)) {
            current.text += ` ${line}`;
        } else {
            current = { kind: 'paragraph', text: line };
            blocks.push(current);
        }
    }
    return blocks;
}

function plain(line: string) {
    return line
        .replaceAll('**', '')
        .replaceAll('`', '')
        .replaceAll(/\[([^\]]+)\]\([^)]+\)/g, '$1');
}

function summary(line: string) {
    const title = /^\*\*(.+?)\*\*/.exec(line)?.[1];
    const text = plain(title ?? line);
    return text.length <= 110 ? text : `${text.slice(0, 107).replace(/\s+\S*$/, '')}…`;
}

function notes(text: string) {
    const changes = section(
        text,
        /^## (?:Что изменилось|Что вошло в релиз|Changes|Included in this release)$/,
    );
    const bullets = (blocks: NewsBlock[]) => blocks.filter((block) => block.kind === 'item');
    const brief = bullets(section(text, /^## (?:Коротко|Highlights)$/));
    return {
        highlights: (brief.length ? brief : bullets(changes))
            .slice(0, 3)
            .map((block) => summary(block.text)),
        changes: changes.map(({ kind, text: value }) => ({ kind, text: plain(value) })),
    };
}

/** Vite embeds only the change lists, without install instructions or remote content. */
export function newsCatalog(root: string, version: string): NewsEntry[] {
    const dir = nodePath.join(root, 'docs/releases');
    const files = readdirSync(dir);
    // Archived notes can exist for builds that never shipped. The current build can
    // precede its changelog entry, including when it is a prerelease.
    const changelog = readFileSync(nodePath.join(root, 'CHANGELOG.md'), 'utf8');
    const published = new Set(
        Array.from(changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\]/gm), (match) => match[1]),
    );
    return files
        .filter((file) => file.startsWith('v') && file.endsWith('.md'))
        .map((file) => file.slice(1, -3))
        .filter(
            (v) =>
                releaseVersion(v) &&
                (v === version || (published.has(v) && compareVersions(v, version) < 0)),
        )
        .toSorted((a, b) => compareVersions(b, a))
        .map((v) => {
            const read = (suffix: string) =>
                notes(readFileSync(nodePath.join(dir, `v${v}${suffix}.md`), 'utf8'));
            const ru = read('');
            const en = files.includes(`v${v}.en.md`) ? read('.en') : ru;
            return { version: v, ru, en };
        });
}
