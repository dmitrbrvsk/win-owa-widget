import { type AppSettings, type Snapshot } from '../shared/types';

import { api } from './api';
import { ConnectionSettings } from './ConnectionSettings';
import { ExtraSettings } from './ExtraSettings';
import { MailPreferences } from './MailPreferences';
import { Preferences } from './Preferences';
import { PrivacyLink } from './PrivacyChoices';
import { FreeTimeRow, HotkeySettings } from './ShortcutSettings';
import { SupportSettings } from './SupportSettings';
import { ToolbarSettings } from './ToolbarSettings';
import { UpdateCheck } from './UpdateCheck';
import { useSettings } from './useSettings';

export function Settings({ snap }: { snap: Snapshot }) {
    const { t, s, setS, lang, save, saved, connectionSettings, preferences, supportSettings } =
        useSettings(snap);
    return (
        <div className='settings'>
            <h1>{t.settingsTitle}</h1>

            <ConnectionSettings {...connectionSettings} />
            <Preferences {...preferences} />

            <MailPreferences
                enabled={s.mailEnabled}
                en={lang === 'en'}
                onChange={(v) => setS({ ...s, mailEnabled: v })}
            />

            <h2 id='appearance-title'>{t.appearance}</h2>
            <div className='card' role='group' aria-labelledby='appearance-title'>
                <div className='setting-row'>
                    <div className='label'>{t.theme}</div>
                    <select
                        className='field'
                        value={s.theme}
                        onChange={(e) =>
                            setS({ ...s, theme: e.target.value as AppSettings['theme'] })
                        }
                    >
                        <option value='system'>{t.themeSystem}</option>
                        <option value='light'>{t.themeLight}</option>
                        <option value='dark'>{t.themeDark}</option>
                    </select>
                </div>
                <div className='setting-row'>
                    <div className='label'>{t.language}</div>
                    <select
                        className='field'
                        value={s.language}
                        onChange={(e) =>
                            setS({ ...s, language: e.target.value as AppSettings['language'] })
                        }
                    >
                        <option value='system'>{t.languageSystem}</option>
                        <option value='ru'>Русский</option>
                        <option value='en'>English</option>
                    </select>
                </div>
                <div className='setting-row'>
                    <div className='label'>{t.popupSize}</div>
                    <select
                        className='field'
                        value={s.popupSize}
                        onChange={(e) =>
                            setS({ ...s, popupSize: e.target.value as AppSettings['popupSize'] })
                        }
                    >
                        <option value='compact'>{t.sizeCompact}</option>
                        <option value='regular'>{t.sizeRegular}</option>
                        <option value='large'>{t.sizeLarge}</option>
                    </select>
                </div>
                <FreeTimeRow
                    value={s.showFreeTime}
                    onChange={(v) => setS({ ...s, showFreeTime: v })}
                    t={t}
                />
                <ToolbarSettings
                    settings={s}
                    onChange={(key, value) => setS({ ...s, [key]: value })}
                    t={t}
                    lang={lang}
                />
            </div>

            <HotkeySettings
                value={s.hotkeys}
                saved={snap.settings.hotkeys}
                problems={snap.hotkeyProblems ?? []}
                onChange={(hotkeys) => setS({ ...s, hotkeys })}
                t={t}
            />

            <ExtraSettings key={snap.participantGroups.account} snap={snap} />
            <UpdateCheck version={snap.version} t={t} notice={snap.updateNotice} />
            <PrivacyLink lang={lang} />
            <SupportSettings {...supportSettings} />

            <div className='settings-foot'>
                <button
                    type='button'
                    className='btn primary'
                    onClick={() => {
                        void save();
                    }}
                >
                    {t.save}
                </button>
                <button
                    type='button'
                    className='btn'
                    onClick={() => {
                        void api.closeWindow();
                    }}
                >
                    {t.close}
                </button>
                <button
                    type='button'
                    className='btn'
                    style={{ marginLeft: 'auto' }}
                    title={t.quitHint}
                    onClick={() => {
                        void api.quit();
                    }}
                >
                    {t.quitApp}
                </button>
                {saved && (
                    <span className='msg ok' role='status'>
                        {t.saved}
                    </span>
                )}
            </div>
        </div>
    );
}
