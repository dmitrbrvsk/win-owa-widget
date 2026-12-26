import { duration } from '../shared/format';
import { type Dict, type Lang } from '../shared/i18n';
import { type StatsDay, type StatsPeriodKind } from '../shared/stats';

const locale = (lang: Lang) => (lang === 'en' ? 'en-GB' : 'ru-RU');

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Hours as the app writes durations everywhere else: "3 ч 30 мин". */
export const hoursText = (hours: number, t: Dict) => duration(Math.round(hours * 60), t);

/** "Чт 8 окт" */
export function dayLabel(ms: number, lang: Lang): string {
    const d = new Date(ms);
    const wd = d.toLocaleDateString(locale(lang), { weekday: 'short' }).replace('.', '');
    const dm = d
        .toLocaleDateString(locale(lang), { day: 'numeric', month: 'short' })
        .replace('.', '');
    return `${capital(wd)} ${dm}`;
}

/** "5–11 окт 2026": the period's own dates, so it is clear what the numbers are about. The end is exclusive. */
export function periodLabel(start: number, end: number, lang: Lang): string {
    const from = new Date(start);
    const to = new Date(end - 1);
    const month = (d: Date) =>
        d.toLocaleDateString(locale(lang), { month: 'short' }).replace('.', '');
    return from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear()
        ? `${from.getDate()}–${to.getDate()} ${month(to)} ${to.getFullYear()}`
        : `${from.getDate()} ${month(from)} – ${to.getDate()} ${month(to)} ${to.getFullYear()}`;
}

export const periodName = (p: StatsPeriodKind, t: Dict, lang: Lang) =>
    ({
        thisWeek: t.statsThisWeek,
        lastWeek: t.statsLastWeek,
        last4Weeks: t.statsLast4Weeks,
        thisMonth: lang === 'ru' ? 'Этот месяц' : 'This month',
        lastMonth: lang === 'ru' ? 'Прошлый месяц' : 'Last month',
    })[p];

export function Metric({
    label,
    value,
    hint,
    title,
}: {
    label: string;
    value: string;
    hint?: string;
    title?: string;
}) {
    return (
        <div className='st-metric' title={title}>
            <div className='st-value tnum'>{value}</div>
            <div className='st-mlabel'>{label}</div>
            {hint ? <div className='st-mhint ter'>{hint}</div> : null}
        </div>
    );
}

/** Hours of meetings per day, as plain bars: no chart library, so nothing is drawn that the page cannot style. */
export function DayChart({
    days,
    t,
    lang,
    today,
}: {
    days: readonly StatsDay[];
    t: Dict;
    lang: Lang;
    today: number;
}) {
    // The tallest bar sets the scale; a period with no hours in it must not divide by zero.
    const max = days.reduce((m, d) => Math.max(m, d.hours), 0) || 1;
    return (
        <div className={`st-chart${days.length > 14 ? ' dense' : ''}`} role='list'>
            {days.map((d) => {
                const parts = [
                    `${dayLabel(d.date, lang)}: ${d.hours > 0 ? hoursText(d.hours, t) : t.statsNothing}`,
                ];
                if (d.meetings) parts.push(t.statsMeetingsN(d.meetings));
                if (d.allDay) parts.push(t.statsAllDay);
                return (
                    <div
                        key={d.date}
                        className={`st-col2${d.weekend ? ' weekend' : ''}${d.date === today ? ' today' : ''}`}
                        role='listitem'
                        aria-label={parts.join(', ')}
                        title={parts.join(', ')}
                    >
                        <div className='st-slot'>
                            {/* A day with a few minutes in it still gets a visible sliver, not a bar rounded away to nothing. */}
                            <div
                                className='st-bar'
                                style={{
                                    height: `${d.hours > 0 ? Math.max(2, Math.round((d.hours / max) * 100)) : 0}%`,
                                }}
                            />
                        </div>
                        {/* An all-day entry has no hours to draw, so the day is marked under the bar instead. */}
                        <div className={`st-allday${d.allDay ? ' on' : ''}`} />
                        <div className='st-dayh tnum'>
                            {d.hours >= 0.05 ? d.hours.toFixed(1) : ''}
                        </div>
                        <div className='st-dayd tnum'>{new Date(d.date).getDate()}</div>
                    </div>
                );
            })}
        </div>
    );
}

export interface Row {
    key: string;
    name: string;
    hours: number;
    meetings: number;
}

/** A list of "name — share of the hours — hours and count": the people, the platforms, the responses. */
export function Breakdown({ rows, t }: { rows: readonly Row[]; t: Dict }) {
    const max = rows.reduce((m, r) => Math.max(m, r.hours), 0) || 1;
    return (
        <ul className='st-rows'>
            {rows.map((r) => (
                <li key={r.key}>
                    <span className='st-rname nowrap' title={r.name}>
                        {r.name}
                    </span>
                    <span className='st-track' aria-hidden='true'>
                        <span
                            className='st-fill'
                            style={{ width: `${Math.round((r.hours / max) * 100)}%` }}
                        />
                    </span>
                    <span className='st-rval tnum'>{hoursText(r.hours, t)}</span>
                    <span className='st-rcount tnum ter'>{r.meetings}</span>
                </li>
            ))}
        </ul>
    );
}
