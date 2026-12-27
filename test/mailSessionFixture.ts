import { vi } from 'vitest';

import { type MailBackend } from '../src/main/mail-backend';
import { type MailDraft as OutgoingDraft } from '../src/main/mail-confirm';
import { MailSession } from '../src/main/mail-session';
import { type MessageHandle } from '../src/main/mcp/mail-handles';
import { DemoMailbox } from '../src/shared/mail-demo';

export const message = new DemoMailbox().message('demo-mail-1');

function originalOf(): MessageHandle {
    return {
        ref: { id: message.id, changeKey: 'fresh' },
        sender: 'colleague@example.com',
        replyTo: ['colleague@example.com'],
        subject: 'Meeting',
        recipients: ['you@example.com', 'team@example.com'],
        incomplete: false,
        excerpt: 'Hello',
        files: [],
        fileCount: 0,
        attachmentList: '',
        bodyHash: '',
    };
}

export function fixture() {
    const source = originalOf();
    const state = { enabled: true, privacy: false, key: 'owner-a' };
    const backend: MailBackend = {
        change: vi.fn(),
        folders: vi.fn(),
        list: vi.fn(),
        thread: vi.fn(),
        expand: vi.fn(),
        attachment: vi.fn(),
        mailInbox: vi.fn(async () => ({ messages: [message] })),
        mailMessage: vi.fn(async () => message),
        original: vi.fn(async () => source),
        sendMail: vi.fn(async () => {}),
        autoReply: vi.fn(),
        disableAutoReply: vi.fn(),
    };
    const confirm = vi.fn<(context: { key: string }, delivery: OutgoingDraft) => Promise<boolean>>(
        async () => true,
    );
    const session = new MailSession((account) => {
        const { key } = state;
        return {
            key,
            label: key,
            backend,
            check() {
                if (!state.enabled || state.privacy || key !== state.key || account !== key)
                    throw new Error('Mail unavailable');
            },
        };
    }, confirm);
    return { state, backend, confirm, session, source };
}
