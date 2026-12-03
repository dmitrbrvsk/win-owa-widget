import { useEffect, useState } from 'react';

import { isEffectivelyCancelled } from '../shared/events';
import { type Lang } from '../shared/i18n';
import { COLORS, duplicateDraft, EMPTY_MEETING, type MeetingExtras } from '../shared/meetingExtras';
import { type CalendarEvent, type EventDetails } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';

const tr = (lang: Lang, ru: string, en: string) => (lang === 'ru' ? ru : en);

export function MeetingExtrasPanel({
    event,
    account,
    lang,
    details,
    toast,
}: {
    event: CalendarEvent;
    account: string;
    lang: Lang;
    details: EventDetails | null;
    toast: (message: string) => void;
}) {
    const [data, setData] = useState<MeetingExtras | null>(null);
    const [task, setTask] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        let alive = true;
        api.getMeetingExtras(account, event.id)
            .then((m) => {
                if (alive) setData(m);
            })
            .catch((e) => {
                if (alive) toast(ipcMessage(e));
            });
        return () => {
            alive = false;
        };
    }, [account, event.id, toast]);
    const patch = (p: Partial<MeetingExtras>) =>
        setData((m) => ({ ...(m ?? EMPTY_MEETING), ...p }));
    const save = async () => {
        if (!data) return;
        setBusy(true);
        try {
            await api.saveMeetingExtras(account, event.id, data);
            toast(tr(lang, 'Сохранено локально', 'Saved locally'));
        } catch (e) {
            toast(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className='extra-panel'>
            <button
                className='btn'
                type='button'
                disabled={!details || event.isAllDay}
                onClick={() => {
                    if (!details) return;
                    try {
                        void api
                            .openCreateMeeting(duplicateDraft(event, details, new Date()))
                            .catch((e) => toast(ipcMessage(e)));
                    } catch (e) {
                        toast(ipcMessage(e));
                    }
                }}
            >
                {tr(lang, 'Дублировать встречу', 'Duplicate meeting')}
            </button>
            {data && (
                <details>
                    <summary>
                        {tr(
                            lang,
                            'Избранное, категория и чек-лист',
                            'Favorites, category and checklist',
                        )}
                    </summary>
                    <label>
                        <input
                            type='checkbox'
                            checked={data.favorite}
                            onChange={(e) => patch({ favorite: e.target.checked })}
                        />{' '}
                        {tr(lang, 'Закрепить в избранном', 'Pin to favorites')}
                    </label>
                    <label>
                        <input
                            type='checkbox'
                            checked={data.important}
                            onChange={(e) => patch({ important: e.target.checked })}
                        />{' '}
                        {tr(lang, 'Важная встреча', 'Important meeting')}
                    </label>
                    <label>
                        {tr(lang, 'Локальная категория', 'Local category')}
                        <input
                            value={data.category}
                            maxLength={40}
                            onChange={(e) => patch({ category: e.target.value })}
                        />
                    </label>
                    <label>
                        {tr(lang, 'Цвет', 'Color')}
                        <select
                            value={data.color}
                            onChange={(e) =>
                                patch({ color: e.target.value as MeetingExtras['color'] })
                            }
                        >
                            {Object.entries(COLORS).map(([key, color]) => (
                                <option key={key} value={key} style={{ color }}>
                                    {key}
                                </option>
                            ))}
                        </select>
                    </label>
                    <div className='section-title'>
                        {tr(lang, 'Задачи и договоренности', 'Action items')}
                    </div>
                    {data.tasks.map((item) => (
                        <div className='row' key={item.id}>
                            <label className='grow'>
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
                                />{' '}
                                {item.text}
                            </label>
                            <button
                                type='button'
                                className='btn compact'
                                aria-label={tr(lang, 'Удалить задачу', 'Remove task')}
                                onClick={() =>
                                    patch({ tasks: data.tasks.filter((t) => t.id !== item.id) })
                                }
                            >
                                ×
                            </button>
                        </div>
                    ))}
                    <div className='row'>
                        <input
                            className='grow'
                            value={task}
                            maxLength={200}
                            placeholder={tr(lang, 'Новая задача', 'New task')}
                            onChange={(e) => setTask(e.target.value)}
                        />
                        <button
                            className='btn'
                            type='button'
                            disabled={!task.trim() || data.tasks.length >= 30}
                            onClick={() => {
                                patch({
                                    tasks: [
                                        ...data.tasks,
                                        { id: crypto.randomUUID(), text: task.trim(), done: false },
                                    ],
                                });
                                setTask('');
                            }}
                        >
                            +
                        </button>
                    </div>
                    <button
                        type='button'
                        className='btn'
                        disabled={busy}
                        onClick={() => {
                            void save();
                        }}
                    >
                        {tr(lang, 'Сохранить локально', 'Save locally')}
                    </button>
                </details>
            )}
        </div>
    );
}
export function Favorites({
    events,
    now,
    lang,
    onOpen,
}: {
    events: CalendarEvent[];
    now: Date;
    lang: Lang;
    onOpen: (event: CalendarEvent) => void;
}) {
    const favorites = events
        .filter(
            (e) => e.favorite && !isEffectivelyCancelled(e) && Date.parse(e.end) > now.getTime(),
        )
        .toSorted((a, b) => a.start.localeCompare(b.start));
    if (!favorites.length) return null;
    return (
        <div className='extra-panel'>
            <div className='section-title'>★ {tr(lang, 'Избранное', 'Favorites')}</div>
            {favorites.map((e) => (
                <button
                    className='btn extra-favorite'
                    type='button'
                    key={e.id}
                    onClick={() => onOpen(e)}
                >
                    {new Date(e.start).toLocaleString(lang, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                    })}{' '}
                    · {e.title}
                </button>
            ))}
        </div>
    );
}
