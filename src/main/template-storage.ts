import { createHash, randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import nodePath from 'node:path';

import {
    deleteTemplate,
    type MeetingTemplate,
    parseTemplates,
    saveTemplate,
} from '../shared/meeting-templates';

import { decrypt, encrypt, profileDir, readBounded, writeAtomic } from './profile-storage';

const MAX_BYTES = 4 * 1024 * 1024;

function templatePath(account: string): string {
    return nodePath.join(
        profileDir(),
        `templates-${createHash('sha256').update(account).digest('hex')}.bin`,
    );
}

export function removeTemplates(owner: string) {
    const path = templatePath(owner);
    rmSync(path, { force: true });
    rmSync(`${path}.tmp`, { force: true });
}

export class TemplateStorage {
    private demoData = new Map<string, MeetingTemplate[]>();

    constructor(private readonly demo: boolean) {}

    list(account: string): MeetingTemplate[] {
        if (this.demo) return this.demoData.get(account) ?? [];
        const path = templatePath(account);
        if (!existsSync(path)) return [];
        const plain = decrypt(readBounded(path, MAX_BYTES));
        // Do not overwrite an unreadable file: subsequent writes always load and validate it first.
        if (!plain) throw new Error('Cannot decrypt meeting templates');
        const value: unknown = JSON.parse(plain);
        if (
            !value ||
            typeof value !== 'object' ||
            !('version' in value) ||
            value.version !== 1 ||
            !('templates' in value)
        )
            throw new Error('Invalid meeting template file');
        return parseTemplates(value.templates);
    }

    private write(account: string, templates: MeetingTemplate[]): MeetingTemplate[] {
        if (this.demo) this.demoData.set(account, templates);
        else {
            const encrypted = encrypt(JSON.stringify({ version: 1, templates }));
            if (!encrypted || encrypted.length > MAX_BYTES)
                throw new Error('Cannot encrypt meeting templates');
            writeAtomic(templatePath(account), encrypted);
        }
        return templates;
    }

    save(account: string, raw: unknown): MeetingTemplate[] {
        return this.write(account, saveTemplate(this.list(account), raw, randomUUID));
    }

    remove(account: string, id: unknown): MeetingTemplate[] {
        return this.write(account, deleteTemplate(this.list(account), id));
    }
}
