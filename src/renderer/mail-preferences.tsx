import { Fragment } from 'react';

import { type AppSettings } from '../shared/types';

import { Switch } from './toolbar-settings';

type MailSettings = Pick<AppSettings, 'mailEnabled' | 'mailMarkRead'>;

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
            title: en ? 'Enable mail (experimental)' : 'Включить почту (экспериментально)',
            label: en ? 'Enable mail' : 'Включить почту',
            hint: en
                ? 'Folders, search, conversations, attachments and sending via Exchange. Off by default. MCP mail access is configured separately.'
                : 'Папки, поиск, переписки, вложения и отправка через Exchange. По умолчанию выключено. Доступ к почте через MCP настраивается отдельно.',
        },
        {
            key: 'mailMarkRead',
            title: en ? 'Mark as read when opened' : 'Отмечать прочитанным при открытии',
            label: en ? 'Mark as read when opened' : 'Отмечать прочитанным при открытии',
            hint: en
                ? 'Opening a conversation marks its messages as read in Exchange.'
                : 'Открытая переписка отмечается прочитанной в Exchange.',
        },
    ] as const;
    return (
        <Fragment>
            <h2>{en ? 'Mail' : 'Почта'}</h2>
            <div className='card'>
                {(settings.mailEnabled ? rows : rows.slice(0, 1)).map((row) => (
                    <div className='setting-row' key={row.key}>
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
            </div>
        </Fragment>
    );
}
