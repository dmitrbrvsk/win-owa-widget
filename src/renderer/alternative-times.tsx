import { useState } from 'react';

import { type alternatives, shorter } from '../shared/alternatives';
import { conflictsOf } from '../shared/conflicts';
import { displayTitle, isEffectivelyCancelled } from '../shared/events';
import { localDateText, range } from '../shared/format';
import { type Lang } from '../shared/i18n';
import { type CalendarEvent, type ReplyProposal } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';
import { type ShowToast } from './toast';

type Found = Awaited<ReturnType<typeof alternatives>>;
interface Props {
    event: CalendarEvent;
    events: CalendarEvent[];
    lang: Lang;
    toast: ShowToast;
}

function Options({
    event,
    lang,
    toast,
    blockers,
}: Omit<Props, 'events'> & { blockers: CalendarEvent[] }) {
    const [found, setFound] = useState<Found>();
    const [busy, setBusy] = useState(false);
    const ru = lang === 'ru';
    const short = shorter(event, blockers);
    const label = (p: ReplyProposal) =>
        `${localDateText(new Date(p.start), lang, 'dayMonthShort')} · ${range(
            p.start,
            p.end,
            lang,
        )}`;
    async function run(action: () => Promise<void>) {
        setBusy(true);
        try {
            await action();
        } catch (error) {
            toast(ipcMessage(error));
        } finally {
            setBusy(false);
        }
    }
    const edit = (slot: ReplyProposal) => run(() => api.openEditMeeting(event.id, slot));
    async function propose() {
        if (!found) return;
        const comment = [
            `${ru ? 'Предлагаю другое время' : 'Suggested times'} (${
                new Intl.DateTimeFormat().resolvedOptions().timeZone
            })`,
            ...found.choices.map(label),
        ].join('\n');
        const result = await api.replyToMeeting({
            eventId: event.id,
            action: 'tentative',
            comment,
        });
        if (result.status === 'replied')
            toast(ru ? 'Предложение отправлено' : 'Times sent', 'done');
    }
    return (
        <div className='schedule-block'>
            <div className='nowrap'>{displayTitle(event)}</div>
            <div className='schedule-line'>
                <button
                    type='button'
                    className='btn compact'
                    disabled={busy}
                    onClick={() =>
                        run(async () => {
                            setFound(await api.alternativeTimes(event.id));
                        })
                    }
                >
                    {busy ? '…' : ru ? 'Найти другое время' : 'Find other times'}
                </button>
                {short && (
                    <button
                        type='button'
                        className='btn compact'
                        disabled={busy}
                        onClick={() => edit(short)}
                    >
                        {ru ? 'Сократить на 15 мин' : 'Shorten by 15 min'}
                    </button>
                )}
            </div>
            {found && (
                <div className='schedule-options'>
                    <p className='hint'>
                        {ru
                            ? 'Проверены ваши календари и обязательные участники с известным адресом.'
                            : 'Checked your calendars and required people with known addresses.'}
                        {found.partial &&
                            (ru ? ' Не все адреса доступны.' : ' Some addresses unavailable.')}
                    </p>
                    {!found.choices.length && (
                        <p>{ru ? 'Нет общих окон за 7 дней' : 'No shared times in 7 days'}</p>
                    )}
                    {found.choices.map((p) =>
                        event.isOrganizer ? (
                            <button
                                type='button'
                                className='btn compact'
                                disabled={busy}
                                key={p.start}
                                onClick={() => edit(p)}
                            >
                                {label(p)}
                            </button>
                        ) : (
                            <div key={p.start}>{label(p)}</div>
                        ),
                    )}
                    {!event.isOrganizer && found.choices.length > 0 && (
                        <button
                            type='button'
                            className='btn compact'
                            disabled={!event.changeKey || busy}
                            onClick={() => run(propose)}
                        >
                            {ru
                                ? 'Под вопросом · предложить варианты…'
                                : 'Tentative · suggest times…'}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
export function AlternativeTimes(props: Props) {
    const { event, events, lang } = props;
    if (event.isAllDay || isEffectivelyCancelled(event) || event.responseType === 'declined')
        return null;
    const conflicts = conflictsOf(event, events);
    const targets = [event, ...conflicts.filter((e) => e.isOrganizer)].slice(0, 5);
    return (
        <details className='productivity-card'>
            <summary>
                {conflicts.length
                    ? lang === 'ru'
                        ? 'Разрешить конфликт'
                        : 'Resolve conflict'
                    : lang === 'ru'
                      ? 'Подобрать другое время'
                      : 'Reschedule options'}
            </summary>
            {targets.map((target) => (
                <Options
                    {...props}
                    key={target.id + target.start + target.end}
                    event={target}
                    blockers={
                        target === event ? conflicts : [event, ...conflictsOf(target, events)]
                    }
                />
            ))}
        </details>
    );
}
