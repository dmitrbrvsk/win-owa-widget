import * as React from 'react';
import { useMemo, useState } from 'react';

import {
    type MeetingStats,
    meetingStats,
    STATS_PERIODS,
    statsPeriod,
    type StatsPeriodKind,
} from '../shared/stats';
import { type Snapshot } from '../shared/types';

import { AccountPicker } from './account-controls';
import { Alert } from './alert';
import { isBrowserDemo } from './api';
import { useI18n, useNow } from './hooks';
import { Icon } from './icons';
import { MeetingInsights } from './meeting-insights';
import {
    Breakdown,
    DayChart,
    dayLabel,
    hoursText,
    Metric,
    periodLabel,
    periodName,
    type Row,
} from './stats-charts';
import { TeamHours } from './team-stats';
import { useStatsData } from './use-stats-data';

export function Stats({ snap }: { snap: Snapshot }) {
    const { t, lang } = useI18n(snap);
    const now = useNow(60_000);
    const todayMs = useMemo(
        () => new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(),
        [now],
    );

    const [kind, setKind] = useState<StatsPeriodKind>('thisWeek');
    const period = useMemo(() => statsPeriod(kind, new Date(todayMs)), [kind, todayMs]);
    const data = useStatsData(period, isBrowserDemo ? lang : undefined, snap.selectedAccountId);
    const { events, loading, error } = data;

    const stats: MeetingStats = useMemo(
        () =>
            meetingStats(events ?? [], period, {
                workdayStartHour: snap.settings.workdayStartHour,
                workdayEndHour: snap.settings.workdayEndHour,
            }),
        [events, period, snap.settings.workdayStartHour, snap.settings.workdayEndHour],
    );

    const people = useMemo<Row[]>(
        () =>
            stats.people
                .slice(0, 8)
                .map((p) => ({ key: p.key, name: p.name, hours: p.hours, meetings: p.meetings })),
        [stats.people],
    );
    const platforms = useMemo<Row[]>(
        () =>
            stats.platforms.map((p) => ({
                key: p.platform,
                name: t.statsPlatform[p.platform] ?? p.platform,
                hours: p.hours,
                meetings: p.meetings,
            })),
        [stats.platforms, t],
    );
    const answers = useMemo<Row[]>(
        () =>
            stats.responses.map((r) => ({
                key: r.response,
                name: t.statsAnswerName[r.response] ?? r.response,
                hours: r.hours,
                meetings: r.meetings,
            })),
        [stats.responses, t],
    );

    // Nothing counted at all: the breakdowns would be empty boxes, so one explanation stands instead.
    const nothing = stats.meetings === 0 && stats.allDayMeetings === 0;

    return (
        <div className='stats'>
            <header className='st-head'>
                <h1>{t.statsTitle}</h1>
                <AccountPicker snap={snap} />
                <p className='sec'>{t.statsLead}</p>
            </header>

            {/* A failed request means the numbers below are not the truth: say so at the top. */}
            {error && (
                <div className='st-alert'>
                    <Alert
                        title={t.statsFailed}
                        action={{
                            label: t.retry,
                            onClick: () => {
                                data.reload();
                            },
                        }}
                    >
                        {error}
                    </Alert>
                </div>
            )}

            <div className='st-nav'>
                <div className='st-seg' role='radiogroup' aria-label={t.statsPeriod}>
                    {STATS_PERIODS.map((p) => (
                        <button
                            type='button'
                            key={p}
                            role='radio'
                            aria-checked={kind === p}
                            className={`btn${kind === p ? ' on' : ''}`}
                            onClick={() => setKind(p)}
                        >
                            {periodName(p, t, lang)}
                        </button>
                    ))}
                </div>
                <div className='st-range tnum'>{periodLabel(period.start, period.end, lang)}</div>
                <span className='grow' />
                {loading && (
                    <span className='st-loading sec' role='status'>
                        <span className='spin' /> {t.statsLoading}
                    </span>
                )}
                <button
                    type='button'
                    className='icon-btn'
                    onClick={() => {
                        data.reload();
                    }}
                    aria-label={t.statsReload}
                    title={t.statsReload}
                >
                    <Icon name='refresh' size={16} />
                </button>
            </div>

            <div className={`st-scroll scroll${loading ? ' busy' : ''}`}>
                {events ? (
                    <React.Fragment>
                        <section className='st-metrics' aria-label={t.statsTitle}>
                            <Metric
                                label={t.statsTotal}
                                value={hoursText(stats.hours, t)}
                                hint={t.statsTotalHint(hoursText(stats.busyHours, t))}
                            />
                            <Metric
                                label={t.statsShare}
                                value={t.statsPercent(Math.round(stats.shareOfWork * 100))}
                                hint={t.statsShareHint(hoursText(stats.workHours, t))}
                            />
                            <Metric
                                label={t.statsCount(stats.meetings)}
                                value={String(stats.meetings)}
                            />
                            <Metric
                                label={t.statsAvg}
                                value={
                                    stats.meetings
                                        ? hoursText(stats.avgMinutes / 60, t)
                                        : t.statsNothing
                                }
                            />
                            <Metric
                                label={t.statsLongest}
                                value={
                                    stats.longestDay
                                        ? hoursText(stats.longestDay.hours, t)
                                        : t.statsNothing
                                }
                                hint={
                                    stats.longestDay
                                        ? dayLabel(stats.longestDay.date, lang)
                                        : undefined
                                }
                            />
                            <Metric
                                label={t.statsBackToBack(stats.backToBack)}
                                value={String(stats.backToBack)}
                                hint={t.statsBackToBackHint}
                            />
                            <Metric label={t.statsFree} value={hoursText(stats.freeWorkHours, t)} />
                            <Metric
                                label={t.statsAllDay}
                                value={
                                    stats.allDayDays
                                        ? t.statsDaysN(stats.allDayDays)
                                        : t.statsNothing
                                }
                                hint={t.statsAllDayHint(stats.allDayMeetings)}
                            />
                        </section>

                        {stats.ownMeetings > 0 && !loading && !snap.settings.privacyMode && (
                            <TeamHours
                                key={JSON.stringify([
                                    snap.selectedAccountId,
                                    period.start,
                                    period.end,
                                ])}
                                period={period}
                                source={snap.selectedAccountId}
                                ru={lang === 'ru'}
                            />
                        )}
                        <MeetingInsights
                            snap={snap}
                            events={events}
                            stats={stats}
                            previous={data.previous}
                            previousEvents={data.previousEvents}
                            comparisonError={data.comparisonError}
                        />

                        {nothing ? (
                            <section className='st-card st-empty'>
                                <div>{t.statsEmpty}</div>
                                <div className='hint sec'>{t.statsEmptyHint}</div>
                            </section>
                        ) : (
                            <React.Fragment>
                                <section className='st-card'>
                                    <h2>{t.statsPerDay}</h2>
                                    <DayChart days={stats.days} t={t} lang={lang} today={todayMs} />
                                </section>

                                <div className='st-cols'>
                                    <section className='st-card'>
                                        <h2>{t.statsWho}</h2>
                                        {people.length ? (
                                            <Breakdown rows={people} t={t} />
                                        ) : (
                                            <div className='hint sec'>{t.statsWhoEmpty}</div>
                                        )}
                                        {stats.ownMeetings > 0 && (
                                            <div className='st-own'>
                                                <span className='grow'>{t.statsOwn}</span>
                                                <span className='tnum'>
                                                    {hoursText(stats.ownHours, t)}
                                                </span>
                                                <span className='tnum ter'>
                                                    {stats.ownMeetings}
                                                </span>
                                            </div>
                                        )}
                                        <div className='st-note ter'>{t.statsWhoHint}</div>
                                    </section>

                                    <div className='st-col'>
                                        <section className='st-card'>
                                            <h2>{t.statsWhere}</h2>
                                            <Breakdown rows={platforms} t={t} />
                                        </section>
                                        <section className='st-card'>
                                            <h2>{t.statsAnswer}</h2>
                                            <Breakdown rows={answers} t={t} />
                                        </section>
                                    </div>
                                </div>
                            </React.Fragment>
                        )}

                        <div className='st-note ter'>{t.statsCancelledNote}</div>
                    </React.Fragment>
                ) : (
                    <section className='st-card'>
                        <p className='hint' role='status'>
                            {error ? t.statsFailed : t.statsLoading}
                        </p>
                    </section>
                )}
            </div>
        </div>
    );
}
