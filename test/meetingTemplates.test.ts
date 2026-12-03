import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { TemplateStorage } from '../src/main/templateStorage';
import { parseTemplate, parseTemplates, saveTemplate } from '../src/shared/meetingTemplates';

import { ipcHarness } from './ipcSecurityHarness';

const storage = vi.hoisted(() => ({ dir: '', available: true }));
vi.mock('electron', () => ({
    app: { getPath: () => storage.dir, isPackaged: true },
    safeStorage: {
        isEncryptionAvailable: () => storage.available,
        encryptString: (s: string) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`),
        decryptString: (b: Buffer) => {
            const s = b.toString();
            if (!s.startsWith('enc:')) throw new Error('Invalid encrypted data');
            return Buffer.from(s.slice(4), 'base64').toString();
        },
    },
}));

const draft = {
    name: 'Team sync',
    title: 'Weekly sync',
    duration: 45,
    location: 'Room A',
    body: 'Agenda',
    requiredAttendees: ['team@example.com'],
    optionalAttendees: [],
};

beforeEach(() => {
    storage.dir = mkdtempSync(nodePath.join(tmpdir(), 'owa-template-test-'));
    storage.available = true;
});
afterEach(() => rmSync(storage.dir, { recursive: true, force: true }));

it('validates templates, keeps required/optional distinct and refuses duplicates', () => {
    expect(parseTemplate({ ...draft, optionalAttendees: ['TEAM@example.com'] })).toEqual(draft);
    expect(() => parseTemplate({ ...draft, duration: 1440 })).toThrow();
    expect(() => parseTemplate({ ...draft, requiredAttendees: ['invalid'] })).toThrow();
    const list = saveTemplate([], draft, randomUUID);
    expect(() => saveTemplate(list, draft, randomUUID)).toThrow();
    expect(() => parseTemplates([...list, ...list])).toThrow();
});

it('encrypts templates, persists them per account, and deletes only the selected template', () => {
    const book = new TemplateStorage(false);
    const list = book.save('account-a', draft);
    expect(new TemplateStorage(false).list('account-a')).toEqual(list);
    expect(book.list('account-b')).toEqual([]);
    const [file] = readdirSync(storage.dir);
    expect(file).not.toContain('account-a');
    expect(readFileSync(nodePath.join(storage.dir, file), 'utf8')).not.toContain(
        'team@example.com',
    );
    expect(book.remove('account-a', list[0].id)).toEqual([]);
    expect(new TemplateStorage(false).list('account-a')).toEqual([]);
});

it('does not overwrite a corrupt or inaccessible template store', () => {
    const book = new TemplateStorage(false);
    book.save('a', draft);
    const path = nodePath.join(storage.dir, readdirSync(storage.dir)[0]);
    const original = readFileSync(path);
    storage.available = false;
    expect(() => book.save('a', { ...draft, name: 'New' })).toThrow();
    expect(readFileSync(path)).toEqual(original);
    storage.available = true;
    writeFileSync(path, 'corrupt');
    expect(() => book.save('a', draft)).toThrow();
    expect(readFileSync(path, 'utf8')).toBe('corrupt');
});

it('isolates demo templates in memory and denies reads/writes in privacy mode through IPC', async () => {
    const h = ipcHarness(true);
    const { account } = h.service.participantGroupState();
    const saved = await h.call<Array<{ id: string }>>('saveMeetingTemplate', account, draft);
    expect(saved).toHaveLength(1);
    expect(await h.call('getMeetingTemplates', account)).toEqual(saved);
    await expect(h.call('getMeetingTemplates', 'different-account')).rejects.toThrow();
    await h.call('setPrivacyMode', true);
    await expect(h.call('getMeetingTemplates', account)).rejects.toThrow();
    await expect(h.call('saveMeetingTemplate', account, draft)).rejects.toThrow();
    await expect(h.call('deleteMeetingTemplate', account, saved[0].id)).rejects.toThrow();
    expect(readdirSync(storage.dir)).toEqual([]);
});
