import { oneLine } from '../../shared/text';
import { type OutgoingMail } from '../owa/mailSendSoap';

import { pagedDialogs } from './dialogPages';
import { type MessageHandle } from './mailHandles';

export interface MailDraft extends OutgoingMail {
    original?: MessageHandle;
    saveOnly?: boolean;
    scheduledFor?: number;
}

export interface MailChange {
    action: 'read' | 'unread' | 'flag' | 'unflag' | 'move' | 'unschedule';
    topics: string[];
    count: number;
    destination?: string;
}

const prompts = {
    unschedule: [
        'Отменить отложенную отправку? Письмо будет удалено из очереди.',
        'Cancel scheduled delivery and remove the message from the outbox?',
    ],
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
    const cc = change.cc.length ? `\n${en ? 'Cc' : 'Копия'}: ${change.cc.join(', ')}` : '';
    const draftPrompt = en
        ? 'Save to Exchange Drafts without sending?'
        : 'Сохранить в черновиках Exchange без отправки?';
    const draftAction = en ? 'Save' : 'Сохранить';
    const sendAction = en ? 'Send' : 'Отправить';
    return {
        prompt: change.saveOnly ? draftPrompt : sendPrompts[change.kind][en ? 1 : 0],
        approve: change.saveOnly ? draftAction : sendAction,
        detail: `${originalDetails(change, en)}${en ? 'To' : 'Кому'}: ${to}${cc}\n${en ? 'Subject' : 'Тема'}: ${change.subject}\n\n${change.body}`,
    };
}

export function mailDialogs(change: MailChange | MailDraft, en: boolean, account: string) {
    const { prompt, approve, detail } = description(change, en);
    if ('scheduledFor' in change && change.scheduledFor) {
        const due = new Date(change.scheduledFor);
        const when = due.toLocaleString(en ? 'en-GB' : 'ru-RU', { timeZoneName: 'short' });
        return pagedDialogs({
            type: 'question',
            account,
            en,
            message: en
                ? 'Schedule delivery when the widget is online?'
                : 'Запланировать отправку из виджета при наличии связи?',
            detail: [when, due.toISOString(), detail].join('\n'),
            buttons: en ? ['Cancel', 'Schedule'] : ['Отмена', 'Запланировать'],
        });
    }
    return pagedDialogs({
        type: 'question',
        message: prompt,
        account,
        detail,
        buttons: [en ? 'Cancel' : 'Отмена', approve],
        en,
    });
}
