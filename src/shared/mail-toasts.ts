import { type MailSummary } from './mail';
import { oneLine } from './text';
import { type Lang, type ToastDef } from './toasts';

const sender = ({ from }: MailSummary) => oneLine(from.name || from.address, 80);

/** One notification for whatever one check brought: the letter itself, or how many and from whom. */
export function mailToast(fresh: MailSummary[], label: string | undefined, lang: Lang): ToastDef {
    const en = lang === 'en';
    const account = label ? ` · ${label}` : '';
    if (fresh.length === 1)
        return {
            title: `${sender(fresh[0])}${account}`,
            body: oneLine(fresh[0].subject, 200) || (en ? '(no subject)' : '(без темы)'),
            buttons: [],
        };
    return {
        title: `${en ? 'New emails' : 'Новых писем'}: ${fresh.length}${account}`,
        body: oneLine([...new Set(fresh.map(sender))].join(', '), 200),
        buttons: [],
    };
}
