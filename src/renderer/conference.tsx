import { useEffect, useRef, useState } from 'react';

import { type ConferenceCommand, type ConferenceView } from '../shared/conference';
import { detectMeetingUrl } from '../shared/meeting-url';

import { api } from './api';
import { ipcMessage } from './hooks';
import { ScheduleDialog } from './schedule-dialog';

interface Props {
    source?: string;
    ru: boolean;
    demo: boolean;
    location: string;
    body: string;
    insert: (url: string) => void;
}

const words = (ru: boolean) =>
    ru
        ? {
              room: 'Создать в Толке',
              link: 'Добавить ссылку',
              edit: 'Настроить',
              add: 'Добавить видеоконференцию',
              attached: 'Ссылка уже есть',
              hint: 'Настройка для текущего аккаунта.',
              my: 'Моя постоянная ссылка',
              newRoom: 'Новая комната Толка',
          }
        : {
              room: 'Create in Talk',
              link: 'Add link',
              edit: 'Configure',
              add: 'Add video conference',
              attached: 'Link already added',
              hint: 'Applies to this account.',
              my: 'Personal meeting link',
              newRoom: 'New Talk room',
          };
function hasConference(current: ConferenceView | null, location: string, body: string) {
    return (
        !!detectMeetingUrl(`${location} ${body}`) ||
        (current?.mode === 'link' &&
            (location.includes(current.target) || body.includes(current.target)))
    );
}

export function Conference({ source, ru, demo, location, body, insert }: Props) {
    const [current, setCurrent] = useState<ConferenceView | null>(null);
    const [active, setActive] = useState(false);
    const [mode, setMode] = useState('link');
    const [target, setTarget] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const key = useRef<HTMLInputElement>(null);
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        api.conference({ kind: 'get' }, source)
            .then((value) => {
                if (alive.current) setCurrent(value);
            })
            .catch((e) => {
                if (alive.current) setError(ipcMessage(e));
            });
        return () => {
            alive.current = false;
        };
    }, [source]);
    const t = words(ru);
    const header = ru ? 'Видеоконференция' : 'Video conference';
    const attached = hasConference(current, location, body);
    async function run(action: ConferenceCommand) {
        setError('');
        setBusy(true);
        try {
            const value = await api.conference(action, source);
            if (!alive.current) return;
            if (action.kind === 'forget' || value) setCurrent(value);
            if (value?.url) insert(value.url);
            if (value || action.kind === 'forget') setActive(false);
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    const save = () =>
        run({
            kind: 'save',
            config:
                mode === 'link'
                    ? { mode: 'link', url: target.trim() }
                    : {
                          mode: 'ktalk',
                          space: target.trim(),
                          token: demo ? 'talkusr.demo00000' : (key.current?.value.trim() ?? ''),
                      },
        });
    return (
        <div className='form-row'>
            <span className='form-label'>{header}</span>
            <div className='schedule-line'>
                {current && (
                    <button
                        type='button'
                        className='btn compact'
                        disabled={busy || !!attached}
                        title={current.target}
                        onClick={() => run({ kind: 'use' })}
                    >
                        {current.mode === 'ktalk' ? t.room : t.link}
                    </button>
                )}
                <button
                    type='button'
                    className='btn compact'
                    disabled={busy}
                    onClick={() => {
                        setActive(true);
                        setMode(current?.mode ?? 'link');
                        setTarget(current?.target ?? '');
                        setError('');
                    }}
                >
                    {current ? t.edit : t.add}
                </button>
                {attached && <span className='hint'>{t.attached}</span>}
                {!active && error && (
                    <div className='msg bad' role='alert'>
                        {error}
                    </div>
                )}
            </div>
            {active && (
                <ScheduleDialog title={header} close={() => setActive(false)}>
                    <p className='sec'>{t.hint}</p>
                    <div className='schedule-line'>
                        <select
                            className='field'
                            aria-label={header}
                            value={mode}
                            onChange={(e) => {
                                setMode(e.target.value);
                                setTarget('');
                            }}
                        >
                            <option value='link'>{t.my}</option>
                            <option value='ktalk'>{t.newRoom}</option>
                        </select>
                    </div>
                    <div className='schedule-line'>
                        <input
                            className='field grow'
                            aria-label='URL'
                            value={target}
                            maxLength={2048}
                            onChange={(e) => setTarget(e.target.value)}
                            placeholder={
                                mode === 'link' ? 'https://team.ktalk.ru/myroom' : 'team.ktalk.ru'
                            }
                        />
                    </div>
                    {mode === 'ktalk' && (
                        <p>
                            {demo ? (
                                ru ? (
                                    'Демо без ключа и запросов'
                                ) : (
                                    'Demo without credentials or network'
                                )
                            ) : (
                                <input
                                    type='password'
                                    autoComplete='off'
                                    ref={key}
                                    maxLength={2056}
                                    className='field'
                                    placeholder={ru ? 'Персональный API-ключ' : 'Personal API key'}
                                />
                            )}
                        </p>
                    )}
                    {error && (
                        <p className='msg bad' role='alert'>
                            {error}
                        </p>
                    )}
                    <div className='schedule-line schedule-block'>
                        <button
                            type='button'
                            className='btn primary'
                            disabled={busy || !target.trim()}
                            onClick={save}
                        >
                            {ru ? 'Сохранить' : 'Save'}
                        </button>
                        <button
                            type='button'
                            className='btn'
                            disabled={busy}
                            onClick={() => run({ kind: 'forget' })}
                        >
                            {ru ? 'Забыть настройки' : 'Forget settings'}
                        </button>
                    </div>
                </ScheduleDialog>
            )}
        </div>
    );
}
