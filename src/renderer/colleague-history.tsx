import { useEffect, useRef, useState } from 'react';

import { sharedCandidates, together } from '../shared/colleague-card';
import { displayTitle } from '../shared/events';
import { hm, shortDay } from '../shared/format';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';

interface History {
    found: Awaited<ReturnType<typeof together>>;
    tasks: Map<string, string[]>;
    missing: number;
}
export function ColleagueHistory({
    snap,
    email,
    ru,
    now,
}: {
    snap: Snapshot;
    email: string;
    ru: boolean;
    now: Date;
}) {
    const [busy, setBusy] = useState(false);
    const [history, setHistory] = useState<History>();
    const [error, setError] = useState('');
    const live = useRef(true);
    useEffect(() => {
        live.current = true;
        return () => {
            live.current = false;
        };
    }, []);
    async function load() {
        setBusy(true);
        const found = await together(
            sharedCandidates(snap, now),
            email,
            async (event) => {
                const guests = await api.getAttendeesForSearch(event.id);
                return guests.map((g) => g.email ?? '');
            },
            () => live.current && !document.hidden,
        );
        const tasks = new Map<string, string[]>();
        let missing = 0;
        for (const e of found.matches.slice(0, 30)) {
            if (!live.current || document.hidden) break;
            try {
                // eslint-disable-next-line no-await-in-loop -- stop on close rather than queueing local reads
                const data = await api.getMeetingExtras(snap.participantGroups.account, e.id);
                tasks.set(
                    e.id,
                    data.tasks.filter((task) => !task.done).map((task) => task.text),
                );
            } catch {
                missing += 1;
            }
        }
        if (live.current) {
            setHistory({ found, tasks, missing });
            setBusy(false);
        }
    }
    const lang = ru ? 'ru' : 'en';
    const matches =
        history?.found.matches.filter((e) =>
            snap.events.some((current) => current.id === e.id && current.changeKey === e.changeKey),
        ) ?? [];
    return (
        <div className='schedule-block'>
            <button
                className='btn compact'
                type='button'
                disabled={busy}
                onClick={() => {
                    void load();
                }}
            >
                {busy ? '…' : ru ? 'Общие встречи и задачи' : 'Shared meetings and tasks'}
            </button>
            {error && <div role='alert'>{error}</div>}
            {history && (
                <div className='hint'>
                    {ru ? 'Проверено в загруженном календаре' : 'Checked in loaded calendar'} ·{' '}
                    {history.found.checked}/{history.found.total}
                    {' · '}
                    {ru ? 'Ошибок' : 'Errors'} {history.found.failed + history.missing}
                    <div>
                        {ru
                            ? 'Открытые пункты моих чек-листов за первые 30 встреч'
                            : 'My open checklist items for the first 30 meetings'}
                    </div>
                </div>
            )}
            {history && matches.length === 0 && <div>{ru ? 'Совпадений нет' : 'No matches'}</div>}
            {matches.map((e) => (
                <div key={e.id}>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() => {
                            void api
                                .openCalendar({ eventId: e.id })
                                .catch((err) => setError(ipcMessage(err)));
                        }}
                    >
                        {Date.parse(e.end) <= +now
                            ? ru
                                ? 'Прошла'
                                : 'Past'
                            : ru
                              ? 'В плане'
                              : 'Scheduled'}{' '}
                        · {shortDay(e.start, lang)} {hm(e.start, lang)} · {displayTitle(e)}
                    </button>
                    {history?.tasks.get(e.id)?.map((task, i) => (
                        <div key={JSON.stringify([task, i])}>• {task}</div>
                    ))}
                </div>
            ))}
        </div>
    );
}
