import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { describe, expect, it } from 'vitest';

import { version } from '../package.json';
import { newsCatalog } from '../scripts/news-catalog';

describe('offline release catalog', () => {
    const directory = nodePath.resolve('.');
    it.each(['ru', 'en'] as const)('matches the published %s history through 1.16.1', (lang) => {
        // Arrange
        const name = lang === 'ru' ? 'CHANGELOG.md' : 'CHANGELOG.en.md';
        const changelog = readFileSync(nodePath.join(directory, name), 'utf8');
        const versions = Array.from(changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\]/gm), (m) => m[1]);

        // Act
        const catalog = newsCatalog(directory, '1.16.1');

        // Assert
        expect(catalog.map((entry) => entry.version)).toEqual(
            versions.slice(versions.indexOf('1.16.1')),
        );
        expect(catalog).toHaveLength(23);
        expect(catalog[0][lang].changes.map((block) => block.text)).toContain(
            lang === 'ru' ? 'Важно для клиентов MCP' : 'Important for MCP clients',
        );
        expect(catalog[0][lang].changes.at(-1)?.text).toContain('300');
    });

    it.each([
        ['1.13.0', 'Расписание и изменения.', 'Schedule and changes.'],
        ['1.14.0', 'Первый запуск.', 'First launch.'],
        ['1.15.0', 'Почта через локальный MCP.', 'Mail through local MCP.'],
        ['1.16.0', 'Опоздания и переходы между звонками.', 'Running late and switching calls.'],
        ['1.16.1', 'Напоминания.', 'Reminders.'],
    ])('keeps the localized highlights and change structure for %s', (release, ru, en) => {
        // Arrange
        const catalog = newsCatalog(directory, '1.16.1');

        // Act
        const entry = catalog.find((item) => item.version === release)!;

        // Assert
        expect(entry.ru.highlights[0]).toBe(ru);
        expect(entry.en.highlights[0]).toBe(en);
        expect(entry.ru.changes.map((block) => block.kind)).toEqual(
            entry.en.changes.map((block) => block.kind),
        );
        for (const notes of [entry.ru, entry.en]) {
            expect(notes.highlights).toHaveLength(3);
            expect(notes.changes.map((block) => block.text).join(' ')).not.toMatch(
                /\.blockmap|\.yml|https?:|<details>/,
            );
        }
    });

    it.each(['ru', 'en'] as const)('preserves three separate MCP setup steps in %s', (lang) => {
        // Arrange
        const [entry] = newsCatalog(directory, '1.13.0');

        // Act
        const steps = entry[lang].changes.filter((block) => /^\d+\. /.test(block.text));

        // Assert
        expect(steps.map((step) => step.text.slice(0, 2))).toEqual(['1.', '2.', '3.']);
        expect(steps[1].text).toContain('Local MCP');
    });

    it('preserves release limitations in both languages', () => {
        // Arrange
        const release = '1.12.0';

        // Act
        const [notes] = newsCatalog(directory, release);

        // Assert
        expect(JSON.stringify(notes.ru.changes)).toContain(
            'Проверка приглашения смотрит первый интервал серии',
        );
        expect(JSON.stringify(notes.en.changes)).toContain(
            'The invitation check looks at the first interval',
        );
    });
    it('keeps wrapped items, headings and paragraphs in order without navigation or setup text', () => {
        // Arrange
        const root = mkdtempSync(nodePath.join(tmpdir(), 'owa-news-'));
        try {
            const dir = nodePath.join(root, 'docs/releases');
            mkdirSync(dir, { recursive: true });
            writeFileSync(nodePath.join(root, 'CHANGELOG.md'), '');
            writeFileSync(
                nodePath.join(dir, 'v1.0.0.md'),
                [
                    '## Changes',
                    '- **New.** Wrapped',
                    '  text.',
                    '',
                    '### Important',
                    '',
                    'Read the',
                    '[guide](https://example.org) first.',
                    '',
                    '[Guide](https://example.org)',
                    '## Installation',
                    '- Download',
                ].join('\r\n'),
            );

            // Act
            const [entry] = newsCatalog(root, '1.0.0');

            // Assert
            expect(entry.en.highlights).toEqual(['New.']);
            expect(entry.en.changes).toEqual([
                { kind: 'item', text: 'New. Wrapped text.' },
                { kind: 'heading', text: 'Important' },
                { kind: 'paragraph', text: 'Read the guide first.' },
            ]);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
    it('skips archived 1.4.1 between the published 1.4.0 and 1.4.2 releases', () => {
        // Arrange
        const release = '1.4.2';

        // Act
        const versions = newsCatalog(directory, release).map((entry) => entry.version);

        // Assert
        expect(versions.slice(0, 2)).toEqual(['1.4.2', '1.4.0']);
        expect(versions).not.toContain('1.4.1');
    });
    it('embeds the current prerelease but not a future stable release or other betas', () => {
        // Arrange
        const root = mkdtempSync(nodePath.join(tmpdir(), 'owa-news-'));
        try {
            const dir = nodePath.join(root, 'docs/releases');
            mkdirSync(dir, { recursive: true });
            writeFileSync(nodePath.join(root, 'CHANGELOG.md'), '## [1.12.0]\n## [1.13.0]\n');
            for (const v of ['1.11.0', '1.12.0', '1.13.0-beta.1', '1.13.0-beta.2', '1.13.0']) {
                writeFileSync(nodePath.join(dir, `v${v}.md`), '## Что изменилось\n- Тест');
            }
            const versions = (v: string) => newsCatalog(root, v).map((entry) => entry.version);

            // Act
            const beta = versions('1.13.0-beta.1');
            const final = versions('1.13.0');

            // Assert
            expect(beta).toEqual(['1.13.0-beta.1', '1.12.0']);
            expect(final).toEqual(['1.13.0', '1.12.0']);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
    it('includes the running version, orders versions numerically and omits future notes', () => {
        // Arrange
        const release = '1.10.0';

        // Act
        const all = newsCatalog(directory, version);
        const older = newsCatalog(directory, release);

        // Assert
        expect(all[0].version).toBe(version);
        expect(older.slice(0, 2).map((item) => item.version)).toEqual(['1.10.0', '1.9.0']);
        expect(older.at(-1)?.version).toBe('1.0.0');
    });
    it('includes short localized text and separate change lists without download instructions', () => {
        // Arrange
        const limit = 110;

        // Act
        const catalog = newsCatalog(directory, version);

        // Assert
        for (const entry of catalog) {
            expect(entry.en.changes).not.toEqual(entry.ru.changes);
            for (const notes of [entry.ru, entry.en]) {
                expect(notes.changes.length).toBeGreaterThan(0);
                expect(notes.highlights.length).toBeGreaterThan(0);
                expect(notes.highlights.length).toBeLessThanOrEqual(3);
                expect(notes.highlights.every((line) => line.length <= limit)).toBe(true);
                expect(notes.changes.map((block) => block.text).join(' ')).not.toMatch(
                    /releases\/download|<details>/,
                );
            }
        }
    });
});
