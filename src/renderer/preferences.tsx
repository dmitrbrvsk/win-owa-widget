import { type AppSettings } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';
import { ReminderOptions } from './reminder-options';
import { Switch } from './toolbar-settings';
import { type useSettings } from './use-settings';

export function Preferences({
    lang,
    t,
    setSaveError,
    s,
    setS,
}: ReturnType<typeof useSettings>['preferences']) {
    return (
        <>
            <h2 data-keywords='скрыть имена демонстрация экрана privacy lock screen sharing'>
                {t.privacyTitle}
            </h2>
            <div className='card'>
                <div className='setting-row' data-setting={t.privacyOn}>
                    <div className='label'>
                        <div>{t.privacyTitle}</div>
                        <div className='hint'>{t.privacyHint}</div>
                    </div>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() => {
                            void api.setPrivacyMode(true).catch((e) => setSaveError(ipcMessage(e)));
                        }}
                    >
                        {t.privacyOn}
                    </button>
                </div>
            </div>
            <h2>{t.behaviour}</h2>
            <div className='card'>
                <div
                    data-setting={t.reminderLead}
                    data-keywords='время напоминания минуты уведомления reminder minutes'
                    className='setting-row'
                >
                    <div className='label'>{t.reminderLead}</div>
                    <select
                        className='field'
                        aria-label={t.reminderLead}
                        value={s.reminderMinutes}
                        onChange={(e) => setS({ ...s, reminderMinutes: Number(e.target.value) })}
                    >
                        <option value={-1}>{t.reminderOff}</option>
                        <option value={0}>{t.reminderAtStart}</option>
                        {[1, 2, 5, 10].map((m) => (
                            <option key={m} value={m}>
                                {t.reminderBefore(m)}
                            </option>
                        ))}
                    </select>
                </div>
                <div
                    data-setting={t.reminderStyle}
                    data-keywords='уведомления windows напоминания окно notifications reminder window'
                    className='setting-row'
                >
                    <div className='label'>
                        <div>{t.reminderStyle}</div>
                        <div className='hint'>{t.reminderStyleHint}</div>
                    </div>
                    <select
                        className='field'
                        aria-label={t.reminderStyle}
                        value={s.reminderStyle}
                        onChange={(e) =>
                            setS({
                                ...s,
                                reminderStyle: e.target.value as AppSettings['reminderStyle'],
                            })
                        }
                    >
                        <option value='auto'>{t.reminderStyleAuto}</option>
                        <option value='system'>{t.reminderStyleSystem}</option>
                        <option value='window'>{t.reminderStyleWindow}</option>
                    </select>
                </div>
                <ReminderOptions settings={s} save={setS} lang={lang} />
                <div
                    data-setting={t.syncEvery}
                    data-keywords='синхронизация интервал обновление календаря sync refresh interval'
                    className='setting-row'
                >
                    <div className='label'>{t.syncEvery}</div>
                    <select
                        className='field'
                        aria-label={t.syncEvery}
                        value={s.syncIntervalMinutes}
                        onChange={(e) =>
                            setS({ ...s, syncIntervalMinutes: Number(e.target.value) })
                        }
                    >
                        {[2, 5, 10, 15, 30].map((m) => (
                            <option key={m} value={m}>
                                {t.everyMin(m)}
                            </option>
                        ))}
                    </select>
                </div>
                <div
                    data-setting={t.workday}
                    data-keywords='рабочие часы рабочий день work hours workday'
                    className='setting-row'
                >
                    <div className='label'>
                        <div>{t.workday}</div>
                        <div className='hint'>{t.workdayHint}</div>
                    </div>
                    <div className='row' style={{ gap: 8, alignItems: 'center' }}>
                        <span className='hint'>{t.workdayFrom}</span>
                        <select
                            className='field'
                            style={{ width: 92 }}
                            aria-label={`${t.workday}: ${t.workdayFrom}`}
                            value={s.workdayStartHour}
                            onChange={(e) => {
                                const start = Number(e.target.value);
                                setS({
                                    ...s,
                                    workdayStartHour: start,
                                    workdayEndHour: Math.max(s.workdayEndHour, start + 1),
                                });
                            }}
                        >
                            {Array.from({ length: 24 }, (_, h) => (
                                <option key={h} value={h}>
                                    {String(h).padStart(2, '0')}:00
                                </option>
                            ))}
                        </select>
                        <span className='hint'>{t.workdayTo}</span>
                        <select
                            className='field'
                            style={{ width: 92 }}
                            aria-label={`${t.workday}: ${t.workdayTo}`}
                            value={s.workdayEndHour}
                            onChange={(e) => {
                                const end = Number(e.target.value);
                                setS({
                                    ...s,
                                    workdayEndHour: end,
                                    workdayStartHour: Math.min(s.workdayStartHour, end - 1),
                                });
                            }}
                        >
                            {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                                <option key={h} value={h}>
                                    {String(h % 24).padStart(2, '0')}:00
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
                <div
                    data-setting={t.notifyChanges}
                    data-keywords='центр изменений приглашения перенос отмена уведомления панель приглашений invitations notification change panel'
                    className='setting-row'
                >
                    <div className='label'>
                        <div>{t.notifyChanges}</div>
                        <div className='hint'>{t.notifyChangesHint}</div>
                    </div>
                    <Switch
                        checked={s.notifyChanges}
                        onChange={(v) => setS({ ...s, notifyChanges: v })}
                        label={t.notifyChanges}
                    />
                </div>
                {s.notifyChanges && (
                    <div
                        data-setting={t.changePanel}
                        data-keywords='центр изменения календаря панель уведомления calendar change panel'
                        className='setting-row'
                    >
                        <div className='label'>{t.changePanel}</div>
                        <Switch
                            checked={!!s.changePanel}
                            onChange={(v) => setS({ ...s, changePanel: v })}
                            label={t.changePanel}
                        />
                    </div>
                )}
                <div
                    data-setting={t.launchAtLogin}
                    data-keywords='автозапуск вход запуск startup login launch'
                    className='setting-row'
                >
                    <div className='label'>{t.launchAtLogin}</div>
                    <Switch
                        checked={s.launchAtLogin}
                        onChange={(v) => setS({ ...s, launchAtLogin: v })}
                        label={t.launchAtLogin}
                    />
                </div>
            </div>
        </>
    );
}
