import { useEffect, useMemo, useRef } from 'react';

import { type AvailabilityGrid, type TimeOption } from '../shared/availability';
import { emailKey } from '../shared/email';
import { hm, localDateText } from '../shared/format';
import { type Dict, type Lang } from '../shared/i18n';

import { useAvailabilityGridScroll } from './availability-grid';
import { Icon } from './icons';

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

export const optionText = (o: TimeOption, lang: Lang) =>
    `${dayLabel(o.start, lang)}, ${hhmm(o.start, lang)}–${hhmm(o.end, lang)}`;

interface GridProps {
    grid: AvailabilityGrid;
    selected: TimeOption | null;
    now: number;
    t: Dict;
    lang: Lang;
    today: number;
    optionalEmails: readonly string[];
}

export function Grid({ grid, selected, now, t, lang, today, optionalEmails }: GridProps) {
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

    const initialLeft = useAvailabilityGridScroll(scroller, grid, today, CELL);

    const rowCount = people.length;
    return (
        <div
            className='av-scroll scroll'
            ref={scroller}
            role='region'
            aria-label={t.availTitle}
            style={{ scrollPaddingInlineStart: NAME_W }}
        >
            <div
                className='av-grid'
                style={{
                    // Leave enough trailing space for today to reach the sticky names even on Friday.
                    minWidth: `calc(100% + ${initialLeft}px)`,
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

export function Legend({ t }: { t: Dict }) {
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
