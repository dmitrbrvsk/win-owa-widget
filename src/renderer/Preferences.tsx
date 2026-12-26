import { type AppSettings } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';
import { ReminderOptions } from './ReminderOptions';
import { Switch } from './ToolbarSettings';
import { type useSettings } from './useSettings';

export function Preferences({
    lang,
    t,
    setSaveError,
    s,
    setS,
}: ReturnType<typeof useSettings>['preferences']) {
    return (
        <>
            <h2>{t.privacyTitle}</h2>
            <div className='card'>
                <div className='setting-row'>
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
                <div className='setting-row'>
                    <div className='label'>{t.reminderLead}</div>
                    <select
                        className='field'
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
                <div className='setting-row'>
                    <div className='label'>
                        <div>{t.reminderStyle}</div>
                        <div className='hint'>{t.reminderStyleHint}</div>
                    </div>
                    <select
                        className='field'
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
                <div className='setting-row'>
                    <div className='label'>{t.syncEvery}</div>
                    <select
                        className='field'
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
                <div className='setting-row'>
                    <div className='label'>
                        <div>{t.workday}</div>
                        <div className='hint'>{t.workdayHint}</div>
                    </div>
                    <div className='row' style={{ gap: 8, alignItems: 'center' }}>
                        <span className='hint'>{t.workdayFrom}</span>
                        <select
                            className='field'
                            style={{ width: 92 }}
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
                <div className='setting-row'>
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
                    <div className='setting-row'>
                        <div className='label'>{t.changePanel}</div>
                        <Switch
                            checked={!!s.changePanel}
                            onChange={(v) => setS({ ...s, changePanel: v })}
                            label={t.changePanel}
                        />
                    </div>
                )}
                <div className='setting-row'>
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
