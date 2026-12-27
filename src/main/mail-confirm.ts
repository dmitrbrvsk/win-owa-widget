import { type MailAction } from '../shared/mail';
import { type OutgoingMail } from '../shared/mail-fields';
import { oneLine } from '../shared/text';

import { pagedDialogs } from './mcp/dialog-pages';

export interface MailOriginal {
    sender: string;
    replyTo: string[];
    subject: string;
    recipients: string[];
    incomplete: boolean;
    received?: string;
    excerpt: string;
    files: string[];
    fileCount: number;
}

export interface MailDraft extends OutgoingMail {
    original?: MailOriginal;
}

export interface MailChange {
    action: MailAction;
    topics: string[];
    count: number;
    destination?: string;
}

const prompts = {
    read: ['Отметить прочитанными?', 'Mark as read?'],
    unread: ['Отметить непрочитанными?', 'Mark as unread?'],
    flag: ['Установить флажки?', 'Flag messages?'],
    unflag: ['Снять флажки?', 'Remove flags?'],
    move: ['Переместить письма?', 'Move messages?'],
};

const sendPrompts = {
    new: ['Отправить письмо?', 'Send this email?'],
    reply: ['Отправить ответ?', 'Send this reply?'],
    reply_all: ['Ответить всем?', 'Reply to everyone?'],
    forward: ['Переслать письмо?', 'Forward this message?'],
};

function originalDetails(mail: MailDraft, en: boolean) {
    const source = mail.original;
    if (!source) return '';
    const original = en ? 'Original message' : 'Исходное письмо';
    const lines = [`${original}: ${source.subject} (${source.sender || '—'})`];
    if (mail.kind === 'forward') {
        if (source.received) lines.push((en ? 'Date: ' : 'Дата: ') + source.received);
        if (source.excerpt) lines.push((en ? 'Excerpt: ' : 'Фрагмент: ') + source.excerpt);
        const files = source.files.join(', ') + (source.fileCount > source.files.length ? '…' : '');
        lines.push(`${(en ? 'Attachments: ' : 'Вложений: ') + String(source.fileCount)} ${files}`);
    }
    if (mail.kind === 'reply_all') {
        const label = en ? 'Original To and Cc' : 'Получатели и копия исходного письма';
        lines.push(`${label}: ${source.recipients.join(', ')}`);
        if (source.incomplete)
            lines.push(
                en
                    ? 'Exchange returned an incomplete recipient list.'
                    : 'Exchange вернул неполный список получателей.',
            );
    }
    return `${lines.join('\n')}\n`;
}

function description(change: MailChange | MailDraft, en: boolean) {
    if ('action' in change) {
        const destination = change.destination
            ? `${en ? 'Move to' : 'Куда'}: ${oneLine(change.destination, change.destination.length)}\n`
            : '';
        return {
            prompt: prompts[change.action][en ? 1 : 0],
            approve: en ? 'Confirm' : 'Подтвердить',
            detail: `${destination}${en ? 'Messages' : 'Писем'}: ${change.count}\n${change.topics.map((t) => `• ${oneLine(t, 540)}`).join('\n')}`,
        };
    }
    const everyone = en ? 'original To and Cc' : 'получатели и копия исходного письма';
    const to = change.to.join(', ') || `${change.original?.replyTo.join(', ')} + ${everyone}`;
    const copyLine = (label: string, people: string[] = []) =>
        people.length ? `\n${label}: ${people.join(', ')}` : '';
    const copies =
        copyLine(en ? 'Cc' : 'Копия', change.cc) +
        copyLine(en ? 'Bcc' : 'Скрытая копия', change.bcc);
    return {
        prompt: sendPrompts[change.kind][en ? 1 : 0],
        approve: en ? 'Send' : 'Отправить',
        detail: `${originalDetails(change, en)}${en ? 'To' : 'Кому'}: ${to}${copies}\n${en ? 'Subject' : 'Тема'}: ${change.subject}\n\n${change.body}`,
    };
}

export function mailDialogs(change: MailChange | MailDraft, en: boolean, account: string) {
    const { prompt, approve, detail } = description(change, en);
    return pagedDialogs({
        type: 'question',
        message: prompt,
        account,
        detail,
        buttons: [en ? 'Cancel' : 'Отмена', approve],
        en,
    });
}

/** Only the last page offers Send. A stale account or revoked access invalidates consent. */
export async function confirmMail(
    change: MailChange | MailDraft,
    english: boolean,
    identity: string,
    check: () => void,
    ask: (page: Electron.MessageBoxOptions) => Promise<boolean>,
): Promise<boolean> {
    for (const page of mailDialogs(change, english, identity)) {
        check();
        // eslint-disable-next-line no-await-in-loop -- Pages must be reviewed in order.
        const approved = await ask(page);
        if (!approved) return false;
        check();
    }
    return true;
}
