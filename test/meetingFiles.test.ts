import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { expect, it, vi } from 'vitest';

import { handleMeetingFiles } from '../src/main/meeting-files';
import { mapCalendarItem, parseEventDetails } from '../src/main/owa/parse';

it('flags a meeting with files and exposes only downloadable non-inline attachments', () => {
    const file = {
        AttachmentId: { Id: 'file' },
        Name: 'Plan.txt',
        Size: 4,
        ContentType: 'text/plain',
    };
    const item = {
        Subject: 'Plan',
        Start: '2027-01-11T09:00:00Z',
        End: '2027-01-11T10:00:00Z',
        HasAttachments: true,
    };
    expect(mapCalendarItem(item)).toMatchObject({ hasAttachments: true });
    const details = parseEventDetails({
        Body: {
            CalendarEvent: {
                Attachments: [
                    file,
                    { ...file, IsInline: true },
                    { ...file, __type: 'ItemAttachment:#Exchange' },
                    { Name: 'broken' },
                ],
            },
        },
    });
    expect(details.attachments).toEqual([
        { id: 'file', name: 'Plan.txt', size: 4, contentType: 'text/plain' },
    ]);
});

const file = { id: 'a', name: 'Plan.txt', size: 4, contentType: 'text/plain' };
function request() {
    return {
        files: [file],
        check: vi.fn(),
        download: vi.fn(async () => Buffer.from('Plan')),
        choose: vi.fn(async (): Promise<string | undefined> => undefined),
    };
}
it('blocks unknown files and rechecks authorization after loading a preview', async () => {
    const req = request();
    await expect(handleMeetingFiles(req, 'preview', 'other')).rejects.toThrow();
    expect(req.download).not.toHaveBeenCalled();
    expect(await handleMeetingFiles(req, 'preview', 'a')).toEqual({ text: 'Plan' });
    req.download.mockImplementation(async () => {
        req.check.mockImplementation(() => {
            throw new Error('expired');
        });
        return Buffer.from('hidden');
    });
    await expect(handleMeetingFiles(req, 'preview', 'a')).rejects.toThrow('expired');
});
it('saves all files without overwrites or path traversal and cancels before downloading', async () => {
    const dir = await mkdtemp(nodePath.join(tmpdir(), 'meeting-files-'));
    try {
        const req = request();
        await handleMeetingFiles(req, 'save', 'a');
        expect(req.download).not.toHaveBeenCalled();
        req.choose.mockResolvedValue(dir);
        req.files.push(
            { ...file, id: 'b', name: '../plan.exe' },
            { ...file, id: 'c', name: 'Plan.txt' },
        );
        await writeFile(nodePath.join(dir, 'Plan.txt'), 'Existing');
        expect(await handleMeetingFiles(req, 'all')).toMatchObject({ saved: 3 });
        expect(await readFile(nodePath.join(dir, 'Plan.txt'), 'utf8')).toBe('Existing');
        const names = await readdir(dir);
        expect(names).toHaveLength(4);
        expect(names.some((n) => n.endsWith('.exe'))).toBe(false);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

it('checks the response version and removes duplicate file identifiers', () => {
    const f = { AttachmentId: { Id: 'one' }, Name: 'name.png', Size: 55 };
    const json = { Body: { ItemId: { Id: 'x', ChangeKey: 'new' }, Attachments: [f, f] } };
    expect(parseEventDetails(json, 'different').attachments).toBeUndefined();
    expect(parseEventDetails(json, 'x', 'old').attachments).toBeUndefined();
    expect(parseEventDetails(json, 'x', 'new').attachments).toHaveLength(1);
});
it.each([
    ['89504e470d0a1a0a', 'png'],
    ['ffd8ff', 'jpeg'],
    ['474946383961', 'gif'],
    ['524946460000000057454250', 'webp'],
])('previews raster bytes with signature %s', async (sig, mime) => {
    const req = request();
    req.download.mockResolvedValue(Buffer.from(sig, 'hex'));
    const result = await handleMeetingFiles(req, 'preview', 'a');
    expect(result.image).toMatch(`data:image/${mime};base64,`);
});
it('does not execute or expose an unsupported file and counts failures independently', async () => {
    const dir = await mkdtemp(nodePath.join(tmpdir(), 'meeting-files-'));
    try {
        const req = request();
        req.files[0] = { ...file, name: 'CON.png', contentType: 'image/png' };
        req.download.mockResolvedValue(Buffer.from('<svg onload="bad"></svg>'));
        expect(await handleMeetingFiles(req, 'preview', 'a')).toEqual({});
        req.files.push({ ...file, id: 'big', size: 26 * 1024 * 1024 });
        req.choose.mockResolvedValue(dir);
        expect(await handleMeetingFiles(req, 'all')).toEqual({ saved: 1, failed: 1 });
        expect(await readdir(dir)).toEqual(['_CON.png']);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

it('replaces an existing file after the system dialog, but keeps it when the download fails', async () => {
    const dir = await mkdtemp(nodePath.join(tmpdir(), 'meeting-files-'));
    try {
        const req = request();
        const path = nodePath.join(dir, 'Plan.txt');
        await writeFile(path, 'A longer previous version');
        req.choose.mockResolvedValue(path);
        req.download.mockRejectedValueOnce(new Error('offline'));
        await expect(handleMeetingFiles(req, 'save', 'a')).rejects.toThrow('offline');
        expect(await readFile(path, 'utf8')).toBe('A longer previous version');
        expect(await handleMeetingFiles(req, 'save', 'a')).toEqual({ saved: 1 });
        expect(await readFile(path, 'utf8')).toBe('Plan');
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});
it.each([
    [`${'x'.repeat(170)}.docx`, `${'x'.repeat(155)}.docx`],
    [`${'x'.repeat(170)}.DOCX`, `${'x'.repeat(155)}.DOCX`],
    [`${'x'.repeat(170)}.exe`, `${'x'.repeat(151)}.download`],
    [`${'x'.repeat(154)} ${'y'.repeat(20)}.docx`, `${'x'.repeat(154)}.docx`],
    ['setup.exe', 'setup.exe.download'],
    ['x.download', 'x.download'],
    ['NUL', '_NUL.download'],
    ['nul.txt', '_nul.txt'],
    ['...', '_.download'],
])('suggests a safe name for %s', async (name, expected) => {
    const req = request();
    req.files[0] = { ...file, name };
    await handleMeetingFiles(req, 'save', 'a');
    expect(req.choose).toHaveBeenCalledWith(expected);
});
const text = 'Статья;Сумма';
it.each([
    ['plain UTF-8', Buffer.from(text)],
    ['UTF-8 with BOM', Buffer.from(`\uFEFF${text}`)],
    ['UTF-16 LE', Buffer.from(`\uFEFF${text}`, 'utf16le')],
    ['UTF-16 BE', Buffer.from(`\uFEFF${text}`, 'utf16le').swap16()],
    ['Windows-1251', Buffer.from('d1f2e0f2fcff3bd1f3ecece0', 'hex')],
])('previews Russian text in %s', async (_encoding, bytes) => {
    const req = request();
    req.download.mockResolvedValue(bytes);
    expect(await handleMeetingFiles(req, 'preview', 'a')).toEqual({ text });
});
it('keeps UTF-8 when the preview limit splits a character', async () => {
    const req = request();
    req.download.mockResolvedValue(Buffer.from(`a${'я'.repeat(200_000)}`));
    const { text: shown } = await handleMeetingFiles(req, 'preview', 'a');
    expect(shown).toBe(`a${'я'.repeat(131_071)}\n…`);
});
