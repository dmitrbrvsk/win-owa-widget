import { type RefObject, useEffect, useRef, useState } from 'react';

import { type Slot, slotMinutes } from '../shared/meeting-form';
import { planSeries, SERIES_SAMPLE, type SeriesOption } from '../shared/series-planner';
import { type AvailabilityRequest, type AvailabilityResult, type Snapshot } from '../shared/types';

import { api } from './api';
import { type Form, recurrenceOf } from './create-form-state';
import { ipcMessage } from './hooks';

interface Props {
    form: Form;
    snap: Snapshot;
    ru: boolean;
    apply: (slot: Slot) => void;
}

const KEEP_MS = 5 * 60_000;

/** Every occurrence costs a request, and all free/busy lookups share one limit. */
type Answers = Map<string, { at: number; answer: AvailabilityResult }>;

async function lookup(answers: Answers, request: AvailabilityRequest, snap: Snapshot) {
    const source = snap.selectedAccountId;
    const owner = snap.accounts?.find((a) => a.id === source)?.ownerRevision;
    const key = JSON.stringify([source, owner, request]);
    const known = answers.get(key);
    if (known && Date.now() - known.at < KEEP_MS) return known.answer;
    const answer = await api.getAvailability(request, source);
    // An incomplete answer is asked for again next time.
    if (answer.self && [answer.self, ...answer.people].every((p) => !p.failed))
        answers.set(key, { at: Date.now(), answer });
    return answer;
}

export function SeriesPlanner(props: Props) {
    const answers = useRef<Answers>(new Map());
    const { form, snap } = props;
    if (form.editId || form.isAllDay || form.repeat === 'none' || snap.settings.privacyMode)
        return null;
    const key = JSON.stringify([
        snap.selectedAccountId,
        form.slot,
        form.repeat,
        form.endKind,
        form.count,
        form.until,
        form.required,
        form.optional,
        form.draftRequired,
        form.draftOptional,
        snap.settings.workdayStartHour,
        snap.settings.workdayEndHour,
    ]);
    return <Search key={key} answers={answers} {...props} />;
}

function Search({ form, snap, ru, apply, answers }: Props & { answers: RefObject<Answers> }) {
    const [results, setResults] = useState<SeriesOption[]>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);
    async function find() {
        setBusy(true);
        setError('');
        setResults(undefined);
        try {
            const options = await planSeries(
                {
                    startDate: form.slot.date,
                    preferred: form.slot.start,
                    duration: slotMinutes(form.slot) ?? 0,
                    recurrence: recurrenceOf(form),
                    fromHour: snap.settings.workdayStartHour,
                    toHour: snap.settings.workdayEndHour,
                    required: form.required,
                    optional: form.optional,
                },
                async (request) => {
                    if (!alive.current) throw new Error('Search cancelled');
                    return lookup(answers.current, request, snap);
                },
            );
            if (alive.current) setResults(options);
        } catch (e) {
            if (alive.current) setError(ipcMessage(e));
        } finally {
            if (alive.current) setBusy(false);
        }
    }
    return (
        <div className='form-row'>
            <span className='form-label'>{ru ? 'Время серии' : 'Series time'}</span>
            <div className='series-options'>
                <button
                    type='button'
                    className='btn compact'
                    disabled={busy || !!form.draftRequired || !!form.draftOptional}
                    onClick={() => {
                        void find();
                    }}
                >
                    {busy
                        ? ru
                            ? 'Проверяю…'
                            : 'Checking…'
                        : ru
                          ? 'Найти время для серии'
                          : 'Find a recurring time'}
                </button>
                <div className='hint'>
                    {ru
                        ? `До ${SERIES_SAMPLE} повторений. Учитываются вы и обязательные участники.`
                        : `Up to ${
                              SERIES_SAMPLE
                          } occurrences. Includes you and required attendees.`}
                </div>
                {error && <div role='alert'>{error}</div>}
                {results?.length === 0 && (
                    <div role='status'>
                        {ru ? 'Нет подтвержденных свободных вариантов.' : 'No verified free times.'}
                    </div>
                )}
                {results?.map((o) => (
                    <div key={o.slot.date + o.slot.start}>
                        <button type='button' className='btn compact' onClick={() => apply(o.slot)}>
                            {new Date(`${o.slot.date}T12:00`).toLocaleDateString(
                                ru ? 'ru' : 'en-GB',
                                { weekday: 'short', day: 'numeric', month: 'short' },
                            )}{' '}
                            · {o.slot.start}–{o.slot.end} · {o.free}/{o.total}
                        </button>
                        {o.conflicts.length > 0 && (
                            <div className='hint'>
                                {ru ? 'Заняты · ' : 'Busy · '}
                                {o.conflicts.join(', ')}
                            </div>
                        )}
                        {o.unknown.length > 0 && (
                            <div className='hint'>
                                {ru ? 'Нет данных · ' : 'Unknown · '}
                                {o.unknown.join(', ')}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}
