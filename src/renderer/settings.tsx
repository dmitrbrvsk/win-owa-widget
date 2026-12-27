import { type AppSettings, type Snapshot } from '../shared/types';

import { api } from './api';
import { ConnectionSettings } from './connection-settings';
import { ExtraSettings } from './extra-settings';
import { MailPreferences } from './mail-preferences';
import { Preferences } from './preferences';
import { PrivacyLink } from './privacy-choices';
import { SettingsSearch } from './settings-search';
import { FreeTimeRow, HotkeySettings } from './shortcut-settings';
import { SupportSettings } from './support-settings';
import { ToolbarSettings } from './toolbar-settings';
import { UpdateCheck } from './update-check';
import { useSettings } from './use-settings';

export function Settings({ snap }: { snap: Snapshot }) {
    const { t, s, setS, lang, save, saved, connectionSettings, preferences, supportSettings } =
        useSettings(snap);
    return (
        <div
            className='settings'
            onKeyDownCapture={(e) => {
                // Search can move focus to an action while Enter is still held.
                if (
                    e.repeat &&
                    e.key === 'Enter' &&
                    e.target instanceof HTMLButtonElement &&
                    Object.hasOwn(e.target.dataset, 'setting')
                )
                    e.preventDefault();
            }}
        >
            <h1>{t.settingsTitle}</h1>
            <SettingsSearch lang={lang} />

            <ConnectionSettings {...connectionSettings} />
            <Preferences {...preferences} />

            <MailPreferences
                enabled={s.mailEnabled}
                en={lang === 'en'}
                onChange={(v) => setS({ ...s, mailEnabled: v })}
            />

            <h2
                id='appearance-title'
                data-keywords='внешний вид панель кнопки тулбар оформление свободные окна free time toolbar buttons layout'
            >
                {t.appearance}
            </h2>
            <div className='card' role='group' aria-labelledby='appearance-title'>
                <div
                    data-setting={t.theme}
                    data-keywords='тема темная светлая theme dark light'
                    className='setting-row'
                >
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
                <div
                    data-setting={t.language}
                    data-keywords='язык русский английский language english russian'
                    className='setting-row'
                >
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
                <div
                    data-setting={t.popupSize}
                    data-keywords='размер виджета компактный popup size'
                    className='setting-row'
                >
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
                <label
                    data-setting={lang === 'ru' ? 'Значок в трее' : 'Tray icon'}
                    data-keywords='трей значок обратный отсчет статус умный иконка tray icon smart countdown status'
                    className='setting-row'
                >
                    <span className='label'>
                        {lang === 'ru' ? 'Значок в трее' : 'Tray icon'}
                        <span className='hint' style={{ display: 'block' }}>
                            {lang === 'ru'
                                ? 'Умный режим показывает минуты за 15 минут до встречи. Статус показывает, свободны вы, заняты или скоро встреча.'
                                : 'Smart shows minutes 15 minutes before a meeting. Status shows free, busy or starting soon.'}
                        </span>
                    </span>
                    <select
                        className='field'
                        aria-label={lang === 'ru' ? 'Значок в трее' : 'Tray icon'}
                        value={s.trayMode ?? 'smart'}
                        onChange={(e) =>
                            setS({ ...s, trayMode: e.target.value as AppSettings['trayMode'] })
                        }
                    >
                        <option value='smart'>{lang === 'ru' ? 'Умный' : 'Smart'}</option>
                        <option value='countdown'>
                            {lang === 'ru' ? 'Обратный отсчёт' : 'Countdown'}
                        </option>
                        <option value='status'>{lang === 'ru' ? 'Статус' : 'Status'}</option>
                    </select>
                </label>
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

            <h2
                id='reminders-title'
                data-keywords='важные повторяющиеся история уведомлений профиль презентация отпуск тихий таймер поверх reminders notifications profile timer history recurring important vacation quiet presentation mini'
            >
                {lang === 'ru' ? 'Напоминания и мини-виджет' : 'Reminders and mini widget'}
            </h2>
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
