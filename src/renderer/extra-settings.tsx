import * as React from 'react';
import { useEffect, useState } from 'react';

import { type Lang } from '../shared/i18n';
import {
    DEFAULT_PREFERENCES,
    type ExtraHistory,
    type ExtraPreferences,
    PROFILES,
} from '../shared/meeting-extras';
import { type Snapshot } from '../shared/types';

import { api, isBrowserDemo } from './api';
import { ipcMessage, useI18n } from './hooks';
import { CheckControls } from './invitation-review';
import { NumberField } from './number-field';
import { Switch } from './toolbar-settings';
import { useUnsavedInput } from './unsaved-input';

const tr = (lang: Lang, ru: string, en: string) => (lang === 'ru' ? ru : en);

export function ExtraSettings({ snap }: { snap: Snapshot }) {
    const { lang } = useI18n(snap);
    const [changes, setChanges] = useState<Partial<ExtraPreferences>>({});
    const prefs = { ...(snap.extraPreferences ?? DEFAULT_PREFERENCES), ...changes };
    const changed = !!Object.keys(changes).length;
    useUnsavedInput(changed);
    const [history, setHistory] = useState<ExtraHistory[] | null>(null);
    const [historyRequest, setHistoryRequest] = useState(0);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const { account } = snap.participantGroups;
    const demoLocale = isBrowserDemo ? lang : undefined;
    useEffect(() => {
        if (!historyRequest) return;
        let alive = true;
        void api
            .getExtraHistory(account)
            .then((entries) => {
                if (alive) setHistory(entries);
            })
            .catch((error) => {
                if (alive) setMessage(ipcMessage(error));
            });
        return () => {
            alive = false;
        };
    }, [account, demoLocale, historyRequest]);
    const save = async () => {
        if (!changed) return;
        setBusy(true);
        try {
            await api.saveExtraPreferences(account, changes);
            setChanges({});
            setMessage(tr(lang, 'Сохранено', 'Saved'));
        } catch (e) {
            setMessage(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    };
    const profileLabel = tr(lang, 'Профиль уведомлений', 'Notification profile');
    const smartLabel = tr(lang, 'Умные напоминания', 'Smart reminders');
    const miniLabel = tr(lang, 'Мини-виджет поверх окон', 'Always-on-top mini widget');
    const historyLabel = tr(lang, 'История уведомлений', 'Notification history');
    const rules =
        lang === 'ru'
            ? ['Обычные', 'Важные', 'Повторяющиеся']
            : ['Normal', 'Important', 'Recurring'];
    const profiles = {
        work: tr(lang, 'Рабочий', 'Work'),
        vacation: tr(lang, 'Отпуск', 'Vacation'),
        presentation: tr(lang, 'Презентация', 'Presentation'),
        quiet: tr(lang, 'Тихий (только важные)', 'Quiet (important only)'),
    };
    return (
        <div
            className='card extra-panel reminder-settings'
            role='group'
            aria-labelledby='reminders-title'
        >
            {snap.extrasStorage?.nearLimit && (
                <p className='msg bad' role='status'>
                    {tr(
                        lang,
                        'Хранилище данных встреч почти заполнено.',
                        'Meeting data storage is almost full.',
                    )}
                </p>
            )}
            {snap.extrasStorage?.recovery && (
                <p className='msg bad' role='status'>
                    {snap.extrasStorage.recovery === 'restored'
                        ? tr(
                              lang,
                              'Данные встреч загружены из резервной копии.',
                              'Meeting data was loaded from a backup.',
                          )
                        : tr(
                              lang,
                              'Не удалось открыть данные встреч и резервную копию.',
                              'Meeting data and its backup could not be opened.',
                          )}
                </p>
            )}
            <div
                className='setting-row'
                data-setting={profileLabel}
                data-keywords='профиль уведомлений notification profile'
            >
                <label className='label' htmlFor='notification-profile'>
                    {profileLabel}
                </label>
                <select
                    className='field'
                    id='notification-profile'
                    disabled={busy}
                    value={prefs.profile}
                    onChange={(e) =>
                        setChanges((p) => ({
                            ...p,
                            profile: e.target.value as ExtraPreferences['profile'],
                        }))
                    }
                >
                    {PROFILES.map((p) => (
                        <option key={p} value={p}>
                            {profiles[p]}
                        </option>
                    ))}
                </select>
            </div>
            <div
                className='setting-row'
                data-setting={smartLabel}
                data-keywords='умные напоминания smart reminders важные обычные повторяющиеся normal important recurring'
            >
                <div className='label'>
                    {smartLabel}
                    <div className='hint'>
                        {tr(
                            lang,
                            'Разные сроки для обычных, важных и повторяющихся встреч',
                            'Different timing for normal, important and recurring meetings',
                        )}
                    </div>
                </div>
                <Switch
                    label={smartLabel}
                    disabled={busy}
                    checked={prefs.smart}
                    onChange={(smart) => setChanges((p) => ({ ...p, smart }))}
                />
            </div>
            {prefs.smart && (
                <React.Fragment>
                    <div className='extra-fields'>
                        {(['normal', 'important', 'recurring'] as const).map((key, i) => (
                            <label className='extra-field' key={key} data-setting={rules[i]}>
                                {rules[i]}
                                <NumberField
                                    min={-1}
                                    max={60}
                                    disabled={busy}
                                    value={prefs[key]}
                                    onChange={(value) =>
                                        setChanges((p) => ({ ...p, [key]: value }))
                                    }
                                />
                            </label>
                        ))}
                    </div>
                    <p className='hint'>
                        {tr(
                            lang,
                            'Минуты до встречи; −1 отключает правило. Важные имеют приоритет. Глобальное отключение напоминаний действует всегда.',
                            'Minutes before meeting; −1 disables rule. Important takes precedence. Global reminder disable always applies.',
                        )}
                    </p>
                </React.Fragment>
            )}
            <div
                className='setting-row'
                data-setting={miniLabel}
                data-keywords='мини виджет поверх окон always on top mini widget'
            >
                <div className='label'>{miniLabel}</div>
                <Switch
                    label={miniLabel}
                    disabled={busy}
                    checked={prefs.mini}
                    onChange={(mini) => setChanges((p) => ({ ...p, mini }))}
                />
            </div>
            <CheckControls
                value={prefs.checks}
                ru={lang === 'ru'}
                save={(checks) => setChanges((p) => ({ ...p, checks }))}
            />
            <div className='action-row'>
                <button
                    className='btn'
                    type='button'
                    disabled={busy || !changed}
                    onClick={() => {
                        void save();
                    }}
                >
                    {tr(lang, 'Применить', 'Apply')}
                </button>
                <button
                    type='button'
                    className='btn'
                    data-setting={historyLabel}
                    onClick={() => setHistoryRequest((previous) => previous + 1)}
                >
                    {historyLabel}
                </button>
            </div>
            {message && <p role='status'>{message}</p>}
            {history && (
                <div className='extra-history'>
                    {history.length
                        ? history.map((h) => (
                              <div key={h.key}>
                                  {new Date(h.at).toLocaleString(lang)} ·{' '}
                                  {tr(
                                      lang,
                                      {
                                          reminder: 'Напоминание',
                                          invited: 'Приглашение',
                                          moved: 'Перенос',
                                          venue: 'Место или ссылка',
                                          cancelled: 'Отмена',
                                      }[h.kind],
                                      h.kind,
                                  )}{' '}
                                  ·{' '}
                                  {tr(
                                      lang,
                                      {
                                          shown: h.displayConfirmed
                                              ? 'Показано'
                                              : 'Передано на показ',
                                          suppressed: 'Не показано',
                                          missed: 'Пропущено',
                                          detected: 'Обнаружено',
                                      }[h.status],
                                      {
                                          shown: h.displayConfirmed
                                              ? 'Displayed'
                                              : 'Sent for display',
                                          suppressed: 'Suppressed',
                                          missed: 'Missed',
                                          detected: 'Detected',
                                      }[h.status],
                                  )}{' '}
                                  · {h.title}
                              </div>
                          ))
                        : tr(lang, 'История пуста', 'No history')}
                </div>
            )}
        </div>
    );
}
