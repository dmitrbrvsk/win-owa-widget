import { htmlToText } from '../../shared/html-text';
import { oneLine } from '../../shared/text';
import { type MailMessage } from '../owa/mail-types';

export function sentAt(m: MailMessage) {
    return Date.parse(m.sent ?? m.received ?? '');
}

export function commitment(m: MailMessage) {
    const html = m.bodyHtml?.split(
        /<blockquote\b|<div\b[^>]{0,300}(?:divRplyFwdMsg|gmail_quote)/i,
        1,
    )[0];
    const authored = (html === undefined ? m.preview : htmlToText(html)).split(
        /^[ \t]*(?:>|from:|от:|on .{1,250} wrote:|--.{0,80}(?:original message|исходное сообщение))/im,
        1,
    )[0];
    const text = oneLine(authored, 12_000);
    const cue =
        /(?:^|[^\p{L}])(?:отвечу|пришлю|вышлю|отправлю|вернусь (?:с ответом|с обратной связью|к вам)|уточню|дам (?:ответ|обратную связь)|сообщу|подготовлю|обещаю|i(?:['’]ll| will) (?:reply|respond|send|get back|follow up|check|share))(?!\p{L})/giu;
    for (const hit of text.matchAll(cue)) {
        const before = text.slice(Math.max(0, hit.index - 80), hit.index);
        if (/(?:^|[^\p{L}])не(?: обещаю,? что(?: я)?)?$/iu.test(before)) continue;
        return text.slice(Math.max(0, hit.index - 100), hit.index + 300);
    }
}

export function thisWeek() {
    const now = new Date();
    const monday = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - ((now.getDay() + 6) % 7),
    );
    return { from: monday.getTime(), to: now.getTime() + 1 };
}
