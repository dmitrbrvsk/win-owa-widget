import { oneLine } from '../../shared/text';
import { type OutgoingMail } from '../owa/mailSendSoap';

import { type MessageHandle } from './mailHandles';

export interface MailDraft extends OutgoingMail {
    original?: MessageHandle;
}

export interface MailChange {
    action: 'read' | 'unread' | 'flag' | 'unflag' | 'move';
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
    reply: ['Ответить отправителю?', 'Reply to the sender?'],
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
    const cc = change.cc.length ? `\n${en ? 'Cc' : 'Копия'}: ${change.cc.join(', ')}` : '';
    return {
        prompt: sendPrompts[change.kind][en ? 1 : 0],
        approve: en ? 'Send' : 'Отправить',
        detail: `${originalDetails(change, en)}${en ? 'To' : 'Кому'}: ${to}${cc}\n${en ? 'Subject' : 'Тема'}: ${change.subject}\n\n${change.body}`,
    };
}

// Keep native dialogs readable even for long drafts. Never split a surrogate pair
// or offer Send before the user has seen the final page.
function pages(text: string): string[] {
    const out: string[] = [];
    let page = '';
    let lines = 1;
    for (const char of text) {
        if (page.length + char.length > 1500 || lines > 20) {
            out.push(page);
            page = '';
            lines = 1;
        }
        page += char;
        if (char === '\n') lines += 1;
    }
    if (page) out.push(page);
    return out;
}

export function mailDialogs(change: MailChange | MailDraft, en: boolean, account: string) {
    const { prompt, approve, detail } = description(change, en);
    const parts = pages(detail);
    return parts.map((part, index): Electron.MessageBoxOptions => {
        const final = index === parts.length - 1;
        const step = parts.length > 1 ? ` (${index + 1}/${parts.length})` : '';
        const next = en ? 'Next' : 'Далее';
        return {
            type: 'question',
            title: 'OWA Widget',
            message: `${prompt}${step}\n${oneLine(account, 1024)}`,
            detail: part,
            buttons: [en ? 'Cancel' : 'Отмена', final ? approve : next],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        };
    });
}
