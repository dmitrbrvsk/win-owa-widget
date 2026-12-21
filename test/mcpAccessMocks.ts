import type * as fs from 'node:fs';
import { vi } from 'vitest';

vi.mock('node:fs', async (importOriginal) => {
    const original = await importOriginal<typeof fs>();
    return { ...original, renameSync: vi.fn(original.renameSync) };
});
