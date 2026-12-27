import { Fragment } from 'react';

import { MAIL_SIGNATURE_LIMIT } from '../shared/mail-fields';
import { type AppSettings } from '../shared/types';

import { Switch } from './toolbar-settings';

type MailSettings = Pick<
    AppSettings,
    'mailEnabled' | 'mailMarkRead' | 'mailNotify' | 'mailTray' | 'mailSignature'
>;

export function MailPreferences({
    settings,
    en,
    onChange,
}: {
    settings: MailSettings;
    en: boolean;
    onChange: (patch: Partial<MailSettings>) => void;
}) {
    const rows = [
        {
            key: 'mailEnabled',
            keywords: 'включить почту enable mail',
            title: en ? 'Enable mail (experimental)' : 'Включить почту (экспериментально)',
            label: en ? 'Enable mail' : 'Включить почту',
            hint: en
                ? 'Folders, search, conversations, attachments and sending via Exchange. Off by default. MCP mail access is configured separately.'
                : 'Папки, поиск, переписки, вложения и отправка через Exchange. По умолчанию выключено. Доступ к почте через MCP настраивается отдельно.',
        },
        {
            key: 'mailMarkRead',
            keywords: 'прочитано прочитанным mark read',
            title: en ? 'Mark as read when opened' : 'Отмечать прочитанным при открытии',
            label: en ? 'Mark as read when opened' : 'Отмечать прочитанным при открытии',
            hint: en
                ? 'Opening a conversation marks its messages as read in Exchange.'
                : 'Открытая переписка отмечается прочитанной в Exchange.',
        },
        {
            key: 'mailNotify',
            keywords: 'уведомления новые письма notify new mail',
            title: en ? 'Notify about new mail' : 'Уведомлять о новых письмах',
            label: en ? 'Notify about new mail' : 'Уведомлять о новых письмах',
            hint: en
                ? 'A Windows notification with the sender and the subject.'
                : 'Уведомление Windows с отправителем и темой письма.',
        },
        {
            key: 'mailTray',
            keywords: 'трей окно письма tray popup unread',
            title: en ? 'Show mail in the tray window' : 'Показывать почту в окне у трея',
            label: en ? 'Show mail in the tray window' : 'Показывать почту в окне у трея',
            hint: en
                ? 'The number of unread messages and the latest of them.'
                : 'Число непрочитанных и последние из них.',
        },
    ] as const;
    return (
        <Fragment>
            <h2 id='mail-title' data-keywords='почта письма mail email exchange'>
                {en ? 'Mail' : 'Почта'}
            </h2>
            <div className='card' role='group' aria-labelledby='mail-title'>
                {(settings.mailEnabled ? rows : rows.slice(0, 1)).map((row) => (
                    <div
                        className='setting-row'
                        key={row.key}
                        data-setting={row.title}
                        data-keywords={row.keywords}
                    >
                        <div className='label'>
                            {row.title}
                            <div className='hint'>{row.hint}</div>
                        </div>
                        <Switch
                            checked={settings[row.key]}
                            onChange={(value) => onChange({ [row.key]: value })}
                            label={row.label}
                        />
                    </div>
                ))}
                {settings.mailEnabled && (
                    <Signature value={settings.mailSignature} en={en} onChange={onChange} />
                )}
            </div>
        </Fragment>
    );
}

function Signature({
    value,
    en,
    onChange,
}: {
    value: string;
    en: boolean;
    onChange: (patch: Partial<MailSettings>) => void;
}) {
    const title = en ? 'Signature' : 'Подпись';
    return (
        <div
            className='setting-row mail-signature'
            data-setting={title}
            data-keywords='подпись signature'
        >
            <div className='label'>
                {title}
                <div className='hint'>
                    {en
                        ? 'Added under new letters, replies and forwards.'
                        : 'Добавляется под новыми письмами, ответами и пересылками.'}
                </div>
            </div>
            <textarea
                className='field'
                rows={3}
                maxLength={MAIL_SIGNATURE_LIMIT}
                aria-label={title}
                value={value}
                onChange={(e) => onChange({ mailSignature: e.target.value })}
            />
        </div>
    );
}
