import { writeFile } from 'node:fs/promises';
import nodePath from 'node:path';

import { type FileResult, type MeetingFile } from '../shared/calendar-types';

import { MAIL_ATTACHMENT_MAX_BYTES } from './owa/mail-transport';

interface FileRequest {
    files: MeetingFile[];
    check: () => void;
    choose: (name?: string) => Promise<string | undefined>;
    download: (id: string) => Promise<Buffer>;
}

const MAX_NAME = 160;
const SAFE_EXTENSION =
    /\.(pdf|docx?|xlsx?|pptx?|od[stp]|txt|csv|md|log|json|png|jpe?g|gif|webp|zip|7z|rar|mp[34]|wav|ics)$/i;

function safeName(raw: string) {
    const cleaned = raw.replaceAll(/[^\p{L}\p{N}_. -]/gu, '_').replaceAll(/^[. ]+|[. ]+$/g, '');
    // Shorten the stem only: a file that loses its extension no longer opens.
    const ext = SAFE_EXTENSION.exec(cleaned)?.[0] ?? '.download';
    const stem = cleaned.endsWith(ext) ? cleaned.slice(0, -ext.length) : cleaned;
    const name = stem.slice(0, MAX_NAME - ext.length).replace(/[. ]+$/, '') + ext;
    return /^(con|prn|aux|nul|com\d|lpt\d)\s*\./i.test(name) || name === ext ? `_${name}` : name;
}

/** Text files carry no encoding. Try a BOM, then UTF-8, then the usual encoding of Russian Windows files. */
function decodeText(bytes: Buffer, max: number) {
    const truncated = bytes.length > max;
    const part = bytes.subarray(0, max);
    let text: string;
    if (part[0] === 0xff && part[1] === 0xfe) text = new TextDecoder('utf-16le').decode(part);
    else if (part[0] === 0xfe && part[1] === 0xff) text = new TextDecoder('utf-16be').decode(part);
    else {
        try {
            // A cut can split the last character: streaming mode does not treat that as an error.
            text = new TextDecoder('utf-8', { fatal: true }).decode(part, { stream: truncated });
        } catch {
            text = new TextDecoder('windows-1251').decode(part);
        }
    }
    return truncated ? `${text}\n…` : text;
}

function preview(file: MeetingFile, bytes: Buffer): FileResult {
    const head = bytes.subarray(0, 12).toString('hex');
    let mime = '';
    if (head.startsWith('89504e470d0a1a0a')) mime = 'png';
    if (head.startsWith('ffd8ff')) mime = 'jpeg';
    if (head.startsWith('47494638')) mime = 'gif';
    if (head.startsWith('52494646') && head.endsWith('57454250')) mime = 'webp';
    if (mime) return { image: `data:image/${mime};base64,${bytes.toString('base64')}` };
    if (/\.(txt|csv|md|log|json|ics)$/i.test(file.name) || file.contentType.startsWith('text/')) {
        return { text: decodeText(bytes, 256 * 1024) };
    }
    return {};
}

async function saveUnique(folder: string, file: MeetingFile, bytes: Buffer, check: () => void) {
    const name = safeName(file.name);
    const ext = nodePath.extname(name);
    for (let i = 0; i < 1000; i++) {
        const next = i ? `${name.slice(0, name.length - ext.length)} (${i + 1})${ext}` : name;
        try {
            check();
            // eslint-disable-next-line no-await-in-loop -- Retry only the conflicting name, never overwrite a local file.
            await writeFile(nodePath.join(folder, next), bytes, { flag: 'wx' });
            return;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        }
    }
    throw new Error('Cannot choose a unique file name');
}

export async function handleMeetingFiles(
    req: FileRequest,
    action: unknown,
    fileId?: unknown,
): Promise<FileResult> {
    req.check();
    const load = async (file: MeetingFile) => {
        req.check();
        if (file.size > MAIL_ATTACHMENT_MAX_BYTES) throw new Error('File exceeds 25 MiB');
        const bytes = await req.download(file.id);
        req.check();
        return bytes;
    };
    if (action === 'all' && req.files.length) {
        const folder = await req.choose();
        if (!folder) return {};
        let saved = 0;
        for (const entry of req.files) {
            try {
                // eslint-disable-next-line no-await-in-loop -- Download and write one file at a time to bound memory.
                await saveUnique(folder, entry, await load(entry), req.check);
                saved += 1;
            } catch {
                req.check();
            }
        }
        return { saved, failed: req.files.length - saved };
    }
    const file = req.files.find((f) => f.id === fileId);
    if (!file || (action !== 'preview' && action !== 'save'))
        throw new Error('Attachment unavailable');
    if (action === 'preview') return preview(file, await load(file));
    const path = await req.choose(safeName(file.name));
    if (!path) return {};
    // The system dialog has already asked about replacing an existing file.
    await writeFile(path, await load(file));
    return { saved: 1 };
}
