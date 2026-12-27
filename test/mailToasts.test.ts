import { expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { type MailSummary } from '../src/shared/mail';
import { mailToast } from '../src/shared/mail-toasts';
import { sanitizeSettings } from '../src/shared/validate';

const letter = (name: string, subject: string): MailSummary => ({
    id: name,
    changeKey: '',
    subject,
    from: { name, address: 'someone@example.com' },
    received: '2026-12-27T12:00:00Z',
    isRead: false,
    hasAttachments: false,
});

it('names the sender and the subject of one letter', () => {
    expect(mailToast([letter('Анна', 'Отчёт за декабрь')], 'Работа', 'ru')).toEqual({
        title: 'Анна · Работа',
        body: 'Отчёт за декабрь',
        buttons: [],
    });
});

it('sums several letters up in one notification', () => {
    const fresh = [letter('Анна', 'a'), letter('Пётр', 'b'), letter('Анна', 'c')];
    expect(mailToast(fresh, undefined, 'ru')).toEqual({
        title: 'Новых писем: 3',
        body: 'Анна, Пётр',
        buttons: [],
    });
});

it('keeps a stranger’s subject on one line', () => {
    expect(mailToast([letter('Anna', 'a\nb')], undefined, 'en').body).toBe('a b');
});

it('has both new switches on by default', () => {
    expect(sanitizeSettings({}, DEFAULT_SETTINGS)).toMatchObject({
        mailNotify: true,
        mailTray: true,
    });
    expect(
        sanitizeSettings({ mailNotify: false, mailTray: false }, DEFAULT_SETTINGS),
    ).toMatchObject({ mailNotify: false, mailTray: false });
});
