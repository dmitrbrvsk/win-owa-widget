import { Fragment } from 'react';

import { Switch } from './toolbar-settings';

export function MailPreferences({
    enabled,
    en,
    onChange,
}: {
    enabled: boolean;
    en: boolean;
    onChange: (enabled: boolean) => void;
}) {
    return (
        <Fragment>
            <h2>{en ? 'Mail' : 'Почта'}</h2>
            <div className='card'>
                <div className='setting-row'>
                    <div className='label'>
                        {en ? 'Enable mail (experimental)' : 'Включить почту (экспериментально)'}
                        <div className='hint'>
                            {en
                                ? 'Folders, search, conversations, attachments and sending via Exchange. Off by default. MCP mail access is configured separately.'
                                : 'Папки, поиск, переписки, вложения и отправка через Exchange. По умолчанию выключено. Доступ к почте через MCP настраивается отдельно.'}
                        </div>
                    </div>
                    <Switch
                        checked={enabled}
                        onChange={onChange}
                        label={en ? 'Enable mail' : 'Включить почту'}
                    />
                </div>
            </div>
        </Fragment>
    );
}
