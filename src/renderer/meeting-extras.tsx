import * as React from 'react';
import { useEffect, useId, useState } from 'react';

import { type Lang } from '../shared/i18n';
import { COLORS, duplicateDraft, type MeetingExtras } from '../shared/meeting-extras';
import { type WorkHours } from '../shared/meeting-form';
import { type CalendarEvent, type EventDetails } from '../shared/types';

import { api, isBrowserDemo } from './api';
import { AttendanceControls } from './attendance-controls';
import { ipcMessage } from './hooks';
import { Icon } from './icons';
import { type ExtrasEditor, refreshEditor } from './meeting-extras-editor';
import { type ShowToast } from './toast';
import { useUnsavedInput } from './unsaved-input';

const tr = (lang: Lang, ru: string, en: string) => (lang === 'ru' ? ru : en);
const colorNames: Record<MeetingExtras['color'], [string, string]> = {
    blue: ['Синий', 'Blue'],
    green: ['Зеленый', 'Green'],
    purple: ['Фиолетовый', 'Purple'],
    orange: ['Оранжевый', 'Orange'],
    red: ['Красный', 'Red'],
    teal: ['Бирюзовый', 'Teal'],
};

export function MeetingExtrasPanel({
    hours,
    event,
    account,
    lang,
    details,
    toast,
}: {
    event: CalendarEvent;
    hours?: WorkHours;
    account: string;
    lang: Lang;
    details: EventDetails | null;
    toast: ShowToast;
}) {
    const colorId = useId();
    const [editor, setEditor] = useState<ExtrasEditor | null>(null);
    const data = editor?.draft;
    const [task, setTask] = useState('');
    const [busy, setBusy] = useState(false);
    useUnsavedInput(
        !!task.trim() || JSON.stringify(editor?.draft) !== JSON.stringify(editor?.base),
    );
    const demoLocale = isBrowserDemo ? lang : undefined;
    useEffect(() => {
        let alive = true;
        api.getMeetingExtras(account, event.id)
            .then((m) => {
                if (alive)
                    setEditor((current) =>
                        isBrowserDemo
                            ? refreshEditor(current, account, event.id, m)
                            : { account, eventId: event.id, base: m, draft: m },
                    );
            })
            .catch((e) => {
                if (alive) toast(ipcMessage(e));
            });
        return () => {
            alive = false;
        };
    }, [account, event.id, demoLocale, toast]);
    const patch = (p: Partial<MeetingExtras>) =>
        setEditor((m) => m && { ...m, draft: { ...m.draft, ...p } });
    const save = async () => {
        if (!editor) return;
        setBusy(true);
        try {
            const saved = await api.saveMeetingExtras(account, event.id, editor.draft, editor.base);
            setEditor({ account, eventId: event.id, base: saved, draft: saved });
            toast(tr(lang, 'Сохранено локально', 'Saved locally'), 'done');
        } catch (e) {
            toast(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    };
    return (
        <React.Fragment>
            <div className='action-row'>
                <button
                    className='btn'
                    type='button'
                    disabled={!details || event.isAllDay}
                    onClick={() => {
                        if (!details) return;
                        try {
                            void api
                                .openCreateMeeting(
                                    duplicateDraft(event, details, new Date(), hours),
                                )
                                .catch((e) => toast(ipcMessage(e)));
                        } catch (e) {
                            toast(ipcMessage(e));
                        }
                    }}
                >
                    <Icon name='copy' />
                    {tr(lang, 'Дублировать встречу', 'Duplicate meeting')}
                </button>
            </div>
            {data && (
                <details className='productivity-card'>
                    <summary>
                        {tr(
                            lang,
                            'Избранное, ответы, категория и чек-лист',
                            'Favorites, replies, category and checklist',
                        )}
                    </summary>
                    <div className='extra-panel flush'>
                        <fieldset className='meeting-extras-form' disabled={busy}>
                            <div className='extra-options'>
                                {event.isOrganizer && details && !event.isAllDay && (
                                    <AttendanceControls
                                        ru={lang === 'ru'}
                                        people={details.attendees}
                                        data={data}
                                        patch={patch}
                                    />
                                )}
                                <label className='extra-check'>
                                    <input
                                        type='checkbox'
                                        checked={data.favorite}
                                        onChange={(e) => patch({ favorite: e.target.checked })}
                                    />
                                    {tr(lang, 'Закрепить в избранном', 'Pin to favorites')}
                                </label>
                                <label className='extra-check'>
                                    <input
                                        type='checkbox'
                                        checked={data.important}
                                        onChange={(e) => patch({ important: e.target.checked })}
                                    />
                                    {tr(lang, 'Важная встреча', 'Important meeting')}
                                </label>
                            </div>
                            <div className='extra-fields'>
                                <label className='extra-field'>
                                    {tr(lang, 'Локальная категория', 'Local category')}
                                    <input
                                        className='field'
                                        value={data.category}
                                        maxLength={40}
                                        onChange={(e) => patch({ category: e.target.value })}
                                    />
                                </label>
                                <div className='extra-field'>
                                    <label htmlFor={colorId}>{tr(lang, 'Цвет', 'Color')}</label>
                                    <span className='extra-color'>
                                        <span
                                            className='extra-swatch'
                                            aria-hidden='true'
                                            style={{ backgroundColor: COLORS[data.color] }}
                                        />
                                        <select
                                            id={colorId}
                                            className='field'
                                            value={data.color}
                                            onChange={(e) =>
                                                patch({
                                                    color: e.target.value as MeetingExtras['color'],
                                                })
                                            }
                                        >
                                            {Object.entries(colorNames).map(([key, [ru, en]]) => (
                                                <option key={key} value={key}>
                                                    {tr(lang, ru, en)}
                                                </option>
                                            ))}
                                        </select>
                                    </span>
                                </div>
                            </div>
                            <div className='extra-tasks'>
                                <div className='section-title'>
                                    {tr(lang, 'Задачи и договоренности', 'Action items')}
                                </div>
                                {data.tasks.map((item) => (
                                    <div className='row extra-task' key={item.id}>
                                        <label className='grow extra-check'>
                                            <input
                                                type='checkbox'
                                                checked={item.done}
                                                onChange={(e) =>
                                                    patch({
                                                        tasks: data.tasks.map((t) =>
                                                            t.id === item.id
                                                                ? { ...t, done: e.target.checked }
                                                                : t,
                                                        ),
                                                    })
                                                }
                                            />
                                            <span>{item.text}</span>
                                        </label>
                                        <button
                                            type='button'
                                            className='icon-btn small'
                                            aria-label={tr(lang, 'Удалить задачу', 'Remove task')}
                                            onClick={() =>
                                                patch({
                                                    tasks: data.tasks.filter(
                                                        (t) => t.id !== item.id,
                                                    ),
                                                })
                                            }
                                        >
                                            <Icon name='x' size={14} />
                                        </button>
                                    </div>
                                ))}
                                <div className='row extra-task-entry'>
                                    <input
                                        className='field grow'
                                        aria-label={tr(lang, 'Новая задача', 'New task')}
                                        value={task}
                                        maxLength={200}
                                        placeholder={tr(lang, 'Новая задача', 'New task')}
                                        onChange={(e) => setTask(e.target.value)}
                                    />
                                    <button
                                        className='btn'
                                        type='button'
                                        aria-label={tr(lang, 'Добавить задачу', 'Add task')}
                                        disabled={!task.trim() || data.tasks.length >= 30}
                                        onClick={() => {
                                            patch({
                                                tasks: [
                                                    ...data.tasks,
                                                    {
                                                        id: crypto.randomUUID(),
                                                        text: task.trim(),
                                                        done: false,
                                                    },
                                                ],
                                            });
                                            setTask('');
                                        }}
                                    >
                                        <Icon name='plus' />
                                    </button>
                                </div>
                            </div>
                            <button
                                className='btn primary'
                                type='button'
                                disabled={busy}
                                onClick={() => {
                                    void save();
                                }}
                            >
                                {tr(lang, 'Сохранить локально', 'Save locally')}
                            </button>
                        </fieldset>
                    </div>
                </details>
            )}
        </React.Fragment>
    );
}
