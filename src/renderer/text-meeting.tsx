import { useEffect, useMemo, useState } from 'react';

import { MAX_PEOPLE } from '../shared/availability-slots';
import { dedupeEmails, isEmail } from '../shared/email';
import { range, shortDay } from '../shared/format';
import { localPeople, matchPeople, mergeSuggestions } from '../shared/meeting-form';
import { meetingSuggestions, meetingWindow } from '../shared/meeting-suggestions';
import { type ParsedMeeting, savedGuests } from '../shared/meeting-text';
import { type AvailabilityResult, type PersonSuggestion, type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';

interface Props {
    snap: Snapshot;
    parsed: ParsedMeeting;
    ru: boolean;
    close: () => void;
}
interface Guest {
    name: string;
    candidates: PersonSuggestion[];
    emails: string[];
}
async function resolve(name: string, snap: Snapshot): Promise<Guest> {
    if (isEmail(name.trim())) return { name, emails: [name], candidates: [] };
    const group = savedGuests(name, snap.participantGroups.groups);
    if (group) return { name, emails: group, candidates: [] };
    // A unique local match is submitted to free/busy automatically. Only use
    // organizers known to the mailbox that will receive the query.
    const people = localPeople(snap.events.filter((e) => e.accountId === snap.primaryAccountId));
    const search = async (query: string) => {
        const local = matchPeople(people, query, new Set(), 8);
        const remote = await api.resolvePeople(query, snap.primaryAccountId);
        return mergeSuggestions(local, remote, new Set());
    };
    let candidates = await search(name);
    // Instrumental forms such as Ивановым and Петровым may not match the directory.
    const stem = name.replace(/(?:ым|им|ом|ем)$/iu, '');
    if (!candidates.length && stem !== name && stem.length >= 3) candidates = await search(stem);
    return { name, candidates, emails: candidates.length === 1 ? [candidates[0].email] : [] };
}

export function TextMeeting({ parsed, snap, ru, close }: Props) {
    const [context] = useState(snap);
    const [guests, setGuests] = useState<Guest[]>();
    const [error, setError] = useState('');
    useEffect(() => {
        let live = true;
        void Promise.all(parsed.names.map((name) => resolve(name, context)))
            .then((list) => {
                if (live) setGuests(list);
            })
            .catch((e) => {
                if (live) setError(ipcMessage(e));
            });
        return () => {
            live = false;
        };
    }, [parsed.names, context]);
    const emails = useMemo(() => dedupeEmails(guests?.flatMap((g) => g.emails) ?? []), [guests]);
    const tooMany = emails.length > MAX_PEOPLE;
    const complete = guests?.every((guest) => guest.emails.length > 0);
    return (
        <div className='workday-form schedule-block'>
            <strong>
                {parsed.title} · {shortDay(parsed.day.toISOString(), ru ? 'ru' : 'en')} ·{' '}
                {parsed.duration} {ru ? 'мин' : 'min'}
            </strong>
            {parsed.weekdays && (
                <div>
                    {ru
                        ? 'По будням, 10 повторов. Проверяем первое.'
                        : '10 weekdays. Checking the first date.'}
                </div>
            )}
            {guests?.map((guest, index) => (
                <label key={guest.name}>
                    {guest.name}
                    {guest.candidates.length > 0 ? (
                        <select
                            className='field'
                            value={guest.emails[0] ?? ''}
                            onChange={(e) => {
                                const email = e.target.value;
                                setGuests(
                                    guests.map((g, i) =>
                                        i === index ? { ...g, emails: email ? [email] : [] } : g,
                                    ),
                                );
                            }}
                        >
                            <option value=''>
                                {ru ? 'Выберите коллегу' : 'Choose a colleague'}
                            </option>
                            {guest.candidates.map((p) => (
                                <option key={p.email} value={p.email}>
                                    {p.name} · {p.email}
                                </option>
                            ))}
                        </select>
                    ) : (
                        <span>
                            {guest.emails.join(', ') ||
                                (ru
                                    ? 'Не найден. Уточните имя или укажите email.'
                                    : 'Not found. Edit the name or use email.')}
                        </span>
                    )}
                </label>
            ))}
            {tooMany && <span>{ru ? 'Не более 20 участников' : 'Up to 20 guests'}</span>}
            {error && <span role='alert'>{error}</span>}
            {!guests && !error && <span>{ru ? 'Поиск участников…' : 'Finding guests…'}</span>}
            {complete && !tooMany && (
                <Times key={JSON.stringify(emails)} {...{ parsed, ru, snap, close, emails }} />
            )}
        </div>
    );
}

function Times({ parsed, ru, emails, snap, close }: Props & { emails: string[] }) {
    const lang = ru ? 'ru' : 'en';
    const request = useMemo(() => meetingWindow(parsed.day, emails), [parsed.day, emails]);
    const [checked, setChecked] = useState<{
        snapshot: Snapshot;
        request: typeof request;
        result?: AvailabilityResult;
    }>();
    // Recompute local conflicts immediately. Never present old guest availability while
    // the new calendar snapshot or participant list is being checked.
    const current = checked?.snapshot === snap && checked.request === request ? checked : undefined;
    const pending = emails.length > 0 && !current;
    const data = useMemo(
        () =>
            meetingSuggestions({
                request,
                parsed,
                snap,
                result: current?.result,
                now: new Date(),
            }),
        [request, parsed, snap, current],
    );
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        if (!request.emails.length) return;
        let live = true;
        const load = async () => {
            const result = await api
                .getAvailability(request, snap.primaryAccountId)
                .catch(() => null);
            if (live) setChecked({ snapshot: snap, request, result: result ?? undefined });
        };
        void load().catch((e) => {
            if (live) setError(ipcMessage(e));
        });
        return () => {
            live = false;
        };
    }, [request, snap]);
    const action = (time: number) => {
        const start = new Date(time).toISOString();
        const end = new Date(time + parsed.duration * 60_000).toISOString();
        const draft = async () => {
            if (time <= Date.now()) {
                setError(
                    ru ? 'Время прошло. Исправьте запрос.' : 'Time has passed. Edit the request.',
                );
                return;
            }
            setBusy(true);
            try {
                await api.openCreateMeeting({
                    title: parsed.title,
                    start,
                    end,
                    attendees: emails,
                    ...(parsed.weekdays ? { repeat: 'weekdays' as const } : {}),
                });
                close();
            } catch (e) {
                setError(ipcMessage(e));
                setBusy(false);
            }
        };
        return (
            <button
                type='button'
                className='btn compact'
                key={time}
                disabled={busy}
                onClick={() => {
                    void draft();
                }}
            >
                {ru ? 'Черновик' : 'Draft'} · {range(start, end, lang)}
            </button>
        );
    };
    const status = {
        free: ru ? 'Свободно' : 'Available',
        busy: ru ? 'Есть пересечение. Проверьте другое время.' : 'Conflict. Check other times.',
        unknown: ru ? 'Занятость не подтверждена' : 'Availability unknown',
        search: ru ? 'Свободные окна' : 'Available times',
    };
    return (
        <>
            {error && <span role='alert'>{error}</span>}
            <div className='hint'>
                {pending && data.status !== 'busy'
                    ? ru
                        ? 'Проверяем занятость…'
                        : 'Checking availability…'
                    : status[data.status as keyof typeof status]}
            </div>
            {!pending && (
                <div className='schedule-line'>
                    {parsed.start && action(+parsed.start)}
                    {data.alternatives.map(action)}
                    {!parsed.start &&
                        !data.alternatives.length &&
                        (ru
                            ? 'Нет проверенных вариантов. Укажите время вручную.'
                            : 'No verified slots. Specify a time.')}
                </div>
            )}
        </>
    );
}
