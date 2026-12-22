import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

const load = createRequire(import.meta.url);

it('round trips package metadata through the CommonJS electron-builder adapter', async () => {
    // Arrange
    const dir = mkdtempSync(path.join(tmpdir(), 'widget-plist-'));
    const file = path.join(dir, 'Info.plist');
    const data = { label: 'Календарь & встречи', flags: [true, false], nested: { count: 3 } };
    const adapter = load('app-builder-lib/out/util/plist') as {
        savePlistFile: (name: string, value: unknown) => Promise<void>;
        parsePlistFile: (name: string) => Promise<unknown>;
    };
    try {
        // Act
        await adapter.savePlistFile(file, data);
        const result = await adapter.parsePlistFile(file);

        // Assert
        expect(result).toEqual(data);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

it.each(['app-builder-lib', '@electron/osx-sign', '@electron/universal'])(
    '%s can load the same plist implementation',
    (consumer) => {
        // Arrange
        const fromConsumer = createRequire(load.resolve(consumer));

        // Act
        const entry = fromConsumer.resolve('plist');
        const api = fromConsumer('plist') as { parse: unknown; build: unknown };

        // Assert
        expect(entry).toBe(load.resolve('plist'));
        expect(typeof api.parse).toBe('function');
        expect(typeof api.build).toBe('function');
    },
);
