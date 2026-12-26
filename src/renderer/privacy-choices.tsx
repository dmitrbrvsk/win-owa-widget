import { useState } from 'react';

import { type Dict, type Lang } from '../shared/i18n';
import { type WelcomeChoices } from '../shared/welcome';

import { api } from './api';
import { ipcMessage } from './hooks';
import { Switch } from './toolbar-settings';

export function PrivacyLink({ lang }: { lang: Lang }) {
    const [error, setError] = useState('');
    return (
        <div>
            <button
                type='button'
                className='link-btn'
                onClick={() => {
                    setError('');
                    void api.openPrivacyPolicy().catch((e) => setError(ipcMessage(e)));
                }}
            >
                {lang === 'ru'
                    ? 'Политика конфиденциальности на GitHub'
                    : 'Privacy policy on GitHub'}
            </button>
            {error && <div role='alert'>{error}</div>}
        </div>
    );
}

export function PrivacyChoices({
    t,
    lang,
    choices,
    onChange,
}: {
    t: Dict;
    lang: Lang;
    choices: WelcomeChoices;
    onChange: (value: WelcomeChoices) => void;
}) {
    return (
        <>
            <div className='card wc-options'>
                <div className='setting-row'>
                    <div className='label'>
                        <div>{t.launchAtLogin}</div>
                        <div className='hint'>
                            {lang === 'ru'
                                ? 'Виджет будет запускаться в области уведомлений.'
                                : 'The widget will start in the notification area.'}
                        </div>
                    </div>
                    <Switch
                        checked={choices.launchAtLogin}
                        label={t.launchAtLogin}
                        onChange={(launchAtLogin) => onChange({ ...choices, launchAtLogin })}
                    />
                </div>
                <div className='setting-row'>
                    <div className='label'>
                        <div>{t.updatesAuto}</div>
                        <div className='hint'>{t.updatesAutoHint}</div>
                    </div>
                    <Switch
                        checked={choices.checkUpdates}
                        label={t.updatesAuto}
                        onChange={(checkUpdates) => onChange({ ...choices, checkUpdates })}
                    />
                </div>
            </div>
            <PrivacyLink lang={lang} />
        </>
    );
}
