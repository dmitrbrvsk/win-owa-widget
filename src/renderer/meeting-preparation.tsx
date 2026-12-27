import { useEffect, useState } from 'react';

import { type PreparationData } from '../shared/calendar-planning';
import { type Lang } from '../shared/i18n';
import { type MeetingExtras } from '../shared/meeting-extras';
import { linksInText, urlHost } from '../shared/meeting-url';
import { type CalendarEvent, type EventDetails } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';

interface Props {
    event: CalendarEvent;
    account: string;
    details: EventDetails | null;
    lang: Lang;
}

export function MeetingPreparation({ event, account, details, lang }: Props) {
    const ru = lang === 'ru';
    const [open, setOpen] = useState(event.important === true);
    const [data, setData] = useState<PreparationData | null>(null);
    const [revision, setRevision] = useState(0);
    const [error, setError] = useState('');
    useEffect(() => {
        if (!open) return;
        let alive = true;
        void api
            .getPreparation(account, event.id)
            .then((value) => {
                if (alive) {
                    setData(value);
                    setError('');
                }
            })
            .catch((cause) => {
                if (alive) setError(ipcMessage(cause));
            });
        return () => {
            alive = false;
        };
    }, [account, event.id, open, revision]);
    return (
        <details
            className='productivity-card preparation-card'
            open={open}
            onToggle={(e) => setOpen(e.currentTarget.open)}
        >
            <summary>{ru ? 'Подготовка к встрече' : 'Meeting preparation'}</summary>
            {open && (
                <div className='preparation-content'>
                    <button
                        className='btn compact'
                        type='button'
                        onClick={() => setRevision((n) => n + 1)}
                    >
                        {ru ? 'Обновить подготовку' : 'Refresh preparation'}
                    </button>
                    {data && (
                        <PreparationContext
                            data={data}
                            event={event}
                            details={details}
                            lang={lang}
                        />
                    )}
                    {data && (
                        <PreparationLinks
                            data={data.extras}
                            agenda={details?.bodyText ?? ''}
                            eventId={event.id}
                            account={account}
                            lang={lang}
                            onSaved={(extras) =>
                                setData((current) => current && { ...current, extras })
                            }
                        />
                    )}
                    {error && (
                        <p className='msg bad' role='alert'>
                            {error}
                        </p>
                    )}
                </div>
            )}
        </details>
    );
}

function PreparationContext({
    data,
    event,
    details,
    lang,
}: Omit<Props, 'account'> & { data: PreparationData }) {
    const ru = lang === 'ru';
    const agenda = details?.bodyText ?? event.bodyPreview ?? '';
    const tasks = data.extras.tasks.filter((task) => !task.done);
    return (
        <div className='preparation-context'>
            <h3>{ru ? 'Повестка' : 'Agenda'}</h3>
            <p className='preparation-text'>
                {agenda || (ru ? 'Повестка не заполнена' : 'No agenda yet')}
            </p>
            {data.note && (
                <div>
                    <h3>{ru ? 'Мои заметки' : 'My notes'}</h3>
                    <p className='preparation-text'>{data.note}</p>
                </div>
            )}
            {!!tasks.length && (
                <div>
                    <h3>{ru ? 'Открытые вопросы' : 'Open action items'}</h3>
                    <ul>
                        {tasks.map((task) => (
                            <li key={task.id}>{task.text}</li>
                        ))}
                    </ul>
                </div>
            )}
            {data.previous && (
                <div>
                    <h3>
                        {ru ? 'Предыдущая встреча серии' : 'Previous occurrence'} ·{' '}
                        {new Date(data.previous.start).toLocaleDateString(ru ? 'ru-RU' : 'en-GB')}
                    </h3>
                    <p className='preparation-text'>
                        {data.previous.note || (ru ? 'Без заметок' : 'No notes')}
                    </p>
                    <ul>
                        {data.previous.tasks.map((task) => (
                            <li key={task.id}>{task.text}</li>
                        ))}
                    </ul>
                </div>
            )}
            {event.isRecurring && !data.previous && (
                <p className='hint'>
                    {ru
                        ? 'Предыдущая встреча серии не найдена в загруженном календаре.'
                        : 'No previous occurrence found in the loaded calendar.'}
                </p>
            )}
        </div>
    );
}

function PreparationLinks({
    data,
    agenda,
    eventId,
    account,
    lang,
    onSaved,
}: {
    data: MeetingExtras;
    agenda: string;
    eventId: string;
    account: string;
    lang: Lang;
    onSaved: (extras: MeetingExtras) => void;
}) {
    const ru = lang === 'ru';
    const [url, setUrl] = useState('');
    const [title, setTitle] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pinned = data.links ?? [];
    const saveLinks = async (links: NonNullable<MeetingExtras['links']>) => {
        setBusy(true);
        try {
            onSaved(await api.saveMeetingExtras(account, eventId, { ...data, links }, data));
            setUrl('');
            setTitle('');
            setError('');
        } catch (cause) {
            setError(ipcMessage(cause));
        } finally {
            setBusy(false);
        }
    };
    const open = (link: string, local: boolean) => {
        const promise = local ? api.openPreparationLink(account, eventId, link) : api.openUrl(link);
        void promise.catch((cause) => setError(ipcMessage(cause)));
    };
    return (
        <div>
            <h3>{ru ? 'Материалы' : 'Materials'}</h3>
            <ul className='preparation-links'>
                {linksInText(agenda, 10).map((link) => (
                    <li key={`agenda:${link}`}>
                        <button
                            className='btn compact'
                            type='button'
                            title={link}
                            onClick={() => open(link, false)}
                        >
                            {urlHost(link)}
                        </button>
                    </li>
                ))}
                {pinned.map((link) => (
                    <li key={`pinned:${link.url}`}>
                        <button
                            className='btn compact'
                            type='button'
                            title={link.url}
                            onClick={() => open(link.url, true)}
                        >
                            {link.title || urlHost(link.url)}
                        </button>
                        <button
                            className='btn compact'
                            type='button'
                            disabled={busy}
                            aria-label={ru ? 'Открепить ссылку' : 'Unpin link'}
                            onClick={() => {
                                void saveLinks(pinned.filter((other) => other.url !== link.url));
                            }}
                        >
                            ×
                        </button>
                    </li>
                ))}
            </ul>
            <fieldset disabled={busy} className='preparation-link-editor'>
                <input
                    className='field'
                    aria-label={ru ? 'Название материала' : 'Material title'}
                    placeholder={ru ? 'Название документа' : 'Document title'}
                    value={title}
                    maxLength={100}
                    onChange={(e) => setTitle(e.target.value)}
                />
                <input
                    className='field'
                    type='url'
                    aria-label={ru ? 'Ссылка на материал' : 'Material URL'}
                    placeholder='https://…'
                    value={url}
                    maxLength={2048}
                    onChange={(e) => setUrl(e.target.value)}
                />
                <button
                    className='btn compact'
                    type='button'
                    disabled={!url.trim() || pinned.length >= 10}
                    onClick={() => {
                        void saveLinks([...pinned, { title, url: url.trim() }]);
                    }}
                >
                    {ru ? 'Закрепить ссылку' : 'Pin link'}
                </button>
            </fieldset>
            <p className='hint'>
                {ru
                    ? 'Заметки, задачи и закрепленные ссылки хранятся локально. Открытие закрепленной ссылки потребует подтверждения.'
                    : 'Notes, tasks and pinned links stay on this computer. Opening a pinned link requires confirmation.'}
            </p>
            {error && (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            )}
        </div>
    );
}
