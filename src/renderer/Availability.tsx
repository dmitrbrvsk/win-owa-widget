// Free time search: who is free, tentative, busy or away across a week, and the best times for a meeting.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
    type AvailabilityGrid,
    type TimeOption,
    weekStart,
    weekWindow,
} from '../shared/availability';
import { emailKey } from '../shared/email';
import { hm, localDateText } from '../shared/format';
import { type Dict, type Lang } from '../shared/i18n';
import { localPeople } from '../shared/meetingForm';
import {
    DEFAULT_SMART_PREFERENCES,
    smartMeetingPrefill,
    smartOptions,
    type SmartPreferences,
} from '../shared/smartAvailability';
import { type AvailabilityRequest, type AvailabilityResult, type Snapshot } from '../shared/types';

import { AccountPicker } from './AccountControls';
import { Alert } from './Alert';
import { api, isBrowserDemo } from './api';
import { useAvailabilityGrid, useAvailabilityGridScroll } from './availabilityGrid';
import { ipcMessage, useI18n, useNow } from './hooks';
import { Icon } from './icons';
import { ParticipantGroups } from './ParticipantGroups';
import { PeopleField } from './PeopleField';
import { ShareTime } from './ShareTime';
import { SmartAvailabilityControls, SmartDuration, smartLabels } from './SmartAvailabilityControls';
import { SmartOptionPanel } from './SmartOptionPanel';
import { TeamPanel } from './TeamPanel';
import { useSmartAttendees } from './useSmartAttendees';
import { WatchPanel } from './WatchPanel';

/** Width of one 30-minute column and of the name column, in px (also written to the page as CSS variables). */
const CELL = 14;
const NAME_W = 190;

const STATUS_ORDER = ['free', 'tentative', 'busy', 'oof', 'nodata'] as const;

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function hhmm(ms: number, lang: Lang): string {
    return hm(new Date(ms), lang);
}

/** "Чт 8 окт" */
function dayLabel(ms: number, lang: Lang): string {
    const d = new Date(ms);
    const wd = localDateText(d, lang, 'weekdayShort').replace('.', '');
    const dm = localDateText(d, lang, 'dayMonthShort').replace('.', '');
    return `${capital(wd)} ${dm}`;
}

/** "5–11 окт 2026" */
function weekLabel(start: Date, lang: Lang): string {
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const month = (d: Date) => localDateText(d, lang, 'monthShort').replace('.', '');
    return start.getMonth() === end.getMonth()
        ? `${start.getDate()}–${end.getDate()} ${month(end)} ${end.getFullYear()}`
        : `${start.getDate()} ${month(start)} – ${end.getDate()} ${month(end)} ${end.getFullYear()}`;
}

const optionText = (o: TimeOption, lang: Lang) =>
    `${dayLabel(o.start, lang)}, ${hhmm(o.start, lang)}–${hhmm(o.end, lang)}`;

function Toggle({
    checked,
    onChange,
    label,
}: {
    checked: boolean;
    onChange: (v: boolean) => void;
    label: string;
}) {
    return (
        <label className='av-toggle'>
            <button
                type='button'
                role='switch'
                aria-checked={checked}
                aria-label={label}
                className='switch'
                onClick={() => onChange(!checked)}
            />
            <span>{label}</span>
        </label>
    );
}

interface GridProps {
    grid: AvailabilityGrid;
    selected: TimeOption | null;
    now: number;
    t: Dict;
    lang: Lang;
    today: number;
    optionalEmails: readonly string[];
}

function Grid({ grid, selected, now, t, lang, today, optionalEmails }: GridProps) {
    const scroller = useRef<HTMLDivElement>(null);
    const band = useRef<HTMLDivElement>(null);
    const { slots, days, people } = grid;

    const slotLabels = useMemo(
        () =>
            slots.map(
                (s) => `${dayLabel(s.start, lang)} ${hhmm(s.start, lang)}–${hhmm(s.end, lang)}`,
            ),
        [slots, lang],
    );
    const rows = useMemo(
        () =>
            people.map((p) => {
                const optional =
                    !p.self &&
                    optionalEmails.some((email) => emailKey(email) === emailKey(p.email));
                const name = p.self
                    ? t.availMe
                    : p.email + (optional ? (lang === 'ru' ? ' (необ.)' : ' (opt.)') : '');
                return {
                    name,
                    titles: p.cells.map(
                        (c, i) =>
                            `${name} — ${t.availStatus[c]}${p.notes[i] ? `: ${p.notes[i]}` : ''} (${slotLabels[i]})`,
                    ),
                };
            }),
        [people, t, slotLabels, optionalEmails, lang],
    );

    // The slots the picked option covers, as a column range.
    const band0 = useMemo(() => {
        if (!selected) return null;
        const from = slots.findIndex((s) => s.start >= selected.start);
        if (from === -1) return null;
        let to = from;
        while (to + 1 < slots.length && slots[to + 1].start < selected.end) to += 1;
        return { from, to };
    }, [selected, slots]);

    useEffect(() => {
        if (band.current)
            band.current.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }, [band0?.from, band0?.to]);

    useAvailabilityGridScroll(scroller, grid, today, CELL);

    const rowCount = people.length;
    return (
        <div className='av-scroll scroll' ref={scroller} role='region' aria-label={t.availTitle}>
            <div
                className='av-grid'
                style={{
                    gridTemplateColumns: `${NAME_W}px repeat(${slots.length}, ${CELL}px)`,
                    gridTemplateRows: `26px 20px repeat(${rowCount}, 28px)`,
                }}
            >
                <div className='av-corner' style={{ gridRow: 1, gridColumn: 1 }} />
                <div className='av-corner two' style={{ gridRow: 2, gridColumn: 1 }} />
                {days.map((d) => (
                    <div
                        key={d.date}
                        className={`av-day${d.weekend ? ' weekend' : ''}${d.date === today ? ' today' : ''}`}
                        style={{ gridRow: 1, gridColumn: `${d.first + 2} / span ${d.count}` }}
                    >
                        <span className='av-daylabel'>{dayLabel(d.date, lang)}</span>
                    </div>
                ))}
                {slots.map((s, i) => (
                    <div
                        key={s.start}
                        className={`av-hour${days[s.day].first === i ? ' day-start' : ''}`}
                        style={{ gridRow: 2, gridColumn: i + 2 }}
                    />
                ))}
                {slots.map((s, i) => {
                    const d = new Date(s.start);
                    if (d.getMinutes() !== 0 || d.getHours() % 2 !== 0) return null;
                    // A label spans two hours, but never reaches into the next day's columns.
                    const day = days[s.day];
                    const span = Math.min(4, day.first + day.count - i);
                    return (
                        <div
                            key={`h${s.start}`}
                            className='av-hourlabel tnum'
                            style={{ gridRow: 2, gridColumn: `${i + 2} / span ${span}` }}
                        >
                            {String(d.getHours()).padStart(2, '0')}:00
                        </div>
                    );
                })}

                {rows.map((r, k) => (
                    <div
                        key={people[k].email}
                        className={`av-name${people[k].self ? ' self' : ''}`}
                        style={{ gridRow: k + 3, gridColumn: 1 }}
                        title={people[k].failed ? t.availNoDataWho : r.name}
                    >
                        <span className='nowrap'>{r.name}</span>
                        {people[k].failed && <Icon name='warning' size={13} color='var(--warn)' />}
                    </div>
                ))}
                {people.map((p, k) =>
                    p.cells.map((c, i) => {
                        const first = days[slots[i].day].first === i;
                        return (
                            <div
                                key={`${p.email}-${slots[i].start}`}
                                className={`av-cell ${c}${first ? ' day-start' : ''}${slots[i].end <= now ? ' past' : ''}`}
                                style={{ gridRow: k + 3, gridColumn: i + 2 }}
                                title={rows[k].titles[i]}
                            />
                        );
                    }),
                )}

                {band0 && (
                    <div
                        ref={band}
                        className='av-band'
                        style={{
                            gridRow: `1 / ${rowCount + 3}`,
                            gridColumn: `${band0.from + 2} / ${band0.to + 3}`,
                        }}
                        aria-hidden='true'
                    />
                )}
            </div>
        </div>
    );
}

function Legend({ t }: { t: Dict }) {
    return (
        <ul className='av-legend' aria-label='Legend'>
            {STATUS_ORDER.map((s) => (
                <li key={s}>
                    <span className={`av-swatch ${s}`} />
                    {t.availStatus[s]}
                </li>
            ))}
        </ul>
    );
}

export function Availability({ snap }: { snap: Snapshot }) {
    const { t, lang } = useI18n(snap);
    const now = useNow(60_000);
    const nowMs = now.getTime();

    const [prefs, setPrefs] = useState<SmartPreferences>(DEFAULT_SMART_PREFERENCES);
    const [duration, setDuration] = useState(60);
    const [week, setWeek] = useState(() => weekStart(new Date()));
    const [weekends, setWeekends] = useState(false);
    const [response, setResponse] = useState<{ key: string; value: AvailabilityResult } | null>(
        null,
    );
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pickedStart, setPickedStart] = useState<number | null>(null);
    const [createError, setCreateError] = useState<string | null>(null);
    const local = useMemo(
        () =>
            localPeople(
                snap.events.filter(
                    (event) =>
                        !snap.selectedAccountId || event.accountId === snap.selectedAccountId,
                ),
            ),
        [snap.events, snap.selectedAccountId],
    );
    const l = smartLabels(lang);
    const attendees = useSmartAttendees(t, () => {
        setPickedStart(null);
        setCreateError(null);
    });
    const emailsKey = attendees.emails.map(emailKey).toSorted().join(',');
    const accountsKey = snap.accounts?.map((account) => account.id).join(',');
    type CalendarRequest = AvailabilityRequest & { source?: string; accountsKey?: string };
    const request = useMemo<CalendarRequest>(() => {
        const w = weekWindow(week);
        return {
            emails: emailsKey ? emailsKey.split(',') : [],
            start: w.start.toISOString(),
            end: w.end.toISOString(),
            source: snap.selectedAccountId,
            accountsKey,
        };
    }, [emailsKey, week, snap.selectedAccountId, accountsKey]);

    const requestKey = JSON.stringify(request);
    const latest = useRef(requestKey);
    useEffect(() => {
        latest.current = requestKey;
    }, [requestKey]);
    const result = response?.key === requestKey ? response.value : null;
    const [previousRequestKey, setPreviousRequestKey] = useState(requestKey);
    if (previousRequestKey !== requestKey) {
        setPreviousRequestKey(requestKey);
        setPickedStart(null);
        setError(null);
    }

    // One request at a time (the main process allows no more); a newer one waits and replaces older ones in the queue.
    const running = useRef(false);
    const queued = useRef<CalendarRequest | null>(null);
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- This stable callback drains its ref-backed queue recursively; React Compiler is not used.
    const run = useCallback(async (req: CalendarRequest) => {
        if (JSON.stringify(req) !== latest.current) return;
        if (running.current) {
            queued.current = req;
            return;
        }
        running.current = true;
        setLoading(true);
        try {
            const r = await api.getAvailability(req, req.source);
            if (!queued.current && JSON.stringify(req) === latest.current) {
                setResponse({ key: JSON.stringify(req), value: r });
                setError(null);
            }
        } catch (e) {
            if (JSON.stringify(req) === latest.current) {
                setResponse(null);
                setError(ipcMessage(e));
            }
        } finally {
            running.current = false;
            const next = queued.current;
            queued.current = null;
            if (next) void run(next);
            else setLoading(false);
        }
    }, []);

    const demoLocale = isBrowserDemo ? lang : undefined;
    useEffect(() => {
        const id = setTimeout(() => {
            void run(request);
        }, 300);
        return () => clearTimeout(id);
    }, [request, run, demoLocale]);

    const window0 = useMemo(() => {
        if (result) return { start: Date.parse(result.start), end: Date.parse(result.end) };
        const w = weekWindow(week);
        return { start: w.start.getTime(), end: w.end.getTime() };
    }, [result, week]);

    const fromCalendar = !result?.self;
    const { grid, today: todayMs } = useAvailabilityGrid({
        result,
        events: snap.events,
        windowStart: window0.start,
        windowEnd: window0.end,
        now,
        workdayStartHour: snap.settings.workdayStartHour,
        workdayEndHour: snap.settings.workdayEndHour,
        showWeekends: weekends,
        fallbackSync: snap.demo ? undefined : (snap.sync.lastSuccess ?? null),
        requestedEmails: request.emails,
    });

    const options = useMemo(
        () =>
            result
                ? smartOptions(grid, duration, new Date(nowMs), {
                      preferences: prefs,
                      optionalEmails: attendees.lists.optional,
                      ownEvents: snap.events,
                  })
                : [],
        [result, grid, duration, nowMs, prefs, attendees.lists.optional, snap.events],
    );
    const selected = options.find((o) => o.start === pickedStart) ?? null;

    const names = (list: string[]) => {
        const label = (e: string) => (grid.people.find((p) => p.email === e)?.self ? t.availMe : e);
        const shown = list.slice(0, 3).map(label).join(', ');
        return list.length > 3 ? `${shown} ${t.availAndMore(list.length - 3)}` : shown;
    };

    async function create() {
        if (!selected || loading || attendees.hasDraft) return;
        setCreateError(null);
        try {
            await api.openCreateMeeting(
                smartMeetingPrefill(selected, attendees.lists.required, attendees.lists.optional),
            );
        } catch (e) {
            setCreateError(`${t.availCreateFailed}: ${ipcMessage(e)}`);
        }
    }

    const thisWeek = weekStart(now).getTime();
    const shiftWeek = (n: number) =>
        setWeek((w) => new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7 * n));

    return (
        <div className='avail'>
            <header className='av-head'>
                <div className='schedule-line'>
                    <h1 className='grow'>{t.availTitle}</h1>
                    <TeamPanel
                        snap={snap}
                        emails={attendees.emails}
                        pick={(list) => {
                            attendees.apply(list);
                            setDuration(30);
                            setWeek(weekStart(new Date()));
                            setPrefs({ ...DEFAULT_SMART_PREFERENCES, strictRequired: true });
                        }}
                    />
                    <ShareTime key={accountsKey} snap={snap} ru={lang === 'ru'} />
                    <WatchPanel
                        key={snap.selectedAccountId}
                        source={snap.selectedAccountId}
                        ru={lang === 'ru'}
                        pending={attendees.hasDraft}
                        input={{
                            emails: request.emails,
                            start: request.start,
                            end: request.end,
                            minutes: duration,
                            from: snap.settings.workdayStartHour,
                            until: snap.settings.workdayEndHour,
                            weekends,
                            skipLunch: prefs.avoidLunch,
                            buffer: prefs.bufferMinutes,
                        }}
                    />
                </div>
                <AccountPicker snap={snap} />
                <p className='sec'>{t.availLead}</p>
            </header>

            {/* A failed request means the grid below is not the truth: say so at the top, not under the grid. */}
            {error && (
                <div className='av-alert'>
                    <Alert
                        title={t.availFailed}
                        action={{
                            label: t.retry,
                            onClick: () => {
                                void run(request);
                            },
                        }}
                    >
                        {error}
                    </Alert>
                </div>
            )}

            <ParticipantGroups
                state={snap.participantGroups}
                emails={attendees.emails}
                hasDraft={attendees.hasDraft}
                t={t}
                onApply={attendees.apply}
            />
            <div className='av-bar av-smart-bar'>
                {(['required', 'optional'] as const).map((role) => (
                    <div className='av-field av-smart-person-field' key={role}>
                        <div className='av-label'>{l[role]}</div>
                        <PeopleField
                            key={snap.selectedAccountId}
                            source={snap.selectedAccountId}
                            label={l[role]}
                            t={t}
                            values={attendees.lists[role]}
                            draft={attendees.drafts[role]}
                            onDraft={(value) => attendees.setDraft(role, value)}
                            onAdd={(list, picked) => attendees.add(role, list, picked)}
                            onRemove={(email) => attendees.remove(role, email)}
                            names={attendees.names}
                            local={local}
                            taken={attendees.taken}
                        />
                    </div>
                ))}
                <SmartDuration
                    value={duration}
                    onChange={(value) => {
                        setDuration(value);
                        setPickedStart(null);
                        setCreateError(null);
                    }}
                    lang={lang}
                    t={t}
                />
            </div>
            <div className='hint av-smart-hint'>
                {l.optionalHint} {l.groupHint}
            </div>
            <SmartAvailabilityControls
                value={prefs}
                onChange={(value) => {
                    setPrefs(value);
                    setPickedStart(null);
                    setCreateError(null);
                }}
                lang={lang}
                t={t}
            />

            <div className='av-nav'>
                <button
                    type='button'
                    className='icon-btn'
                    onClick={() => shiftWeek(-1)}
                    aria-label={t.availPrevWeek}
                    title={t.availPrevWeek}
                >
                    <Icon name='chevL' size={16} />
                </button>
                <div className='av-week tnum'>{weekLabel(week, lang)}</div>
                <button
                    type='button'
                    className='icon-btn'
                    onClick={() => shiftWeek(1)}
                    aria-label={t.availNextWeek}
                    title={t.availNextWeek}
                >
                    <Icon name='chevR' size={16} />
                </button>
                <button
                    type='button'
                    className='btn compact'
                    disabled={week.getTime() === thisWeek}
                    onClick={() => setWeek(new Date(thisWeek))}
                >
                    {t.availThisWeek}
                </button>
                <Toggle checked={weekends} onChange={setWeekends} label={t.availWeekends} />
                <span className='grow' />
                {(loading || (!result && !error)) && (
                    <span className='av-loading sec' role='status'>
                        <span className='spin' /> {t.availLoading}
                    </span>
                )}
                <button
                    type='button'
                    className='icon-btn'
                    onClick={() => {
                        void run(request);
                    }}
                    aria-label={t.availReload}
                    title={t.availReload}
                >
                    <Icon name='refresh' size={16} />
                </button>
            </div>

            <div className='av-main'>
                <section className={`av-gridbox${loading || !result ? ' busy' : ''}`}>
                    <Grid
                        grid={grid}
                        selected={selected}
                        now={nowMs}
                        t={t}
                        lang={lang}
                        today={todayMs}
                        optionalEmails={attendees.lists.optional}
                    />
                    <div className='av-foot'>
                        <Legend t={t} />
                        {!error && fromCalendar && !loading && result && (
                            <div className='ter av-note'>{t.availMeFromCalendar}</div>
                        )}
                    </div>
                </section>

                <SmartOptionPanel
                    t={t}
                    lang={lang}
                    options={options}
                    selected={selected}
                    loaded={!!result}
                    failed={!!error}
                    loading={loading}
                    hasAttendees={attendees.emails.length > 0}
                    hasDraft={attendees.hasDraft}
                    createError={createError}
                    preferred={prefs.preferredTime}
                    names={names}
                    formatOption={(o) => optionText(o, lang)}
                    onPick={setPickedStart}
                    onCreate={() => {
                        void create();
                    }}
                />
            </div>
        </div>
    );
}
