import { Fragment } from 'react';

import { Switch } from './ToolbarSettings';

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
                                ? 'Inbox, reading and sending via Exchange. Off by default. When off, mail is hidden and no mail is requested.'
                                : 'Входящие, чтение и отправка через Exchange. По умолчанию выключено. При выключении почта скрыта, запросы к письмам не выполняются.'}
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
