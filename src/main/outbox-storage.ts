import { existsSync, mkdirSync } from 'node:fs';
import nodePath from 'node:path';

import { accountFolder } from './account-files';
import { type Entry, Outbox, parseEntries } from './outbox';
import { decrypt, encrypt, readBounded, writeAtomic } from './profile-storage';

const MAX_BYTES = 12 * 1024 * 1024;
export function openOutbox(id: string, owner: string, check: () => void) {
    const dir = accountFolder(id);
    const path = nodePath.join(dir, 'outbox.bin');
    let entries: Entry[] = [];
    if (existsSync(path)) {
        const plain = decrypt(readBounded(path, MAX_BYTES));
        if (!plain) throw new Error('Cannot decrypt outbox');
        const data = JSON.parse(plain) as { owner: string; entries: unknown };
        if (data.owner !== owner) throw new Error('Outbox account changed');
        entries = parseEntries(data.entries);
    }
    return new Outbox(entries, (next) => {
        check();
        const data = encrypt(JSON.stringify({ owner, entries: next }));
        if (!data || data.length > MAX_BYTES) throw new Error('Cannot save encrypted outbox');
        mkdirSync(dir, { recursive: true });
        writeAtomic(path, data);
    });
}
