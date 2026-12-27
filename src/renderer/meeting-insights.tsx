import { useMemo, useState } from 'react';

import { dateRange, duration } from '../shared/format';
import { meetingInsights } from '../shared/meeting-insights';
import {
    type MeetingStats,
    meetingStats,
    type StatsPeriod,
    type StatsWorkday,
} from '../shared/stats';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { Heatmap } from './insight-heatmap';
import { insightLabels } from './insight-labels';
import { InsightRecommendations } from './insight-recommendations';

interface Props {
    snap: Snapshot;
    events: CalendarEvent[];
    stats: MeetingStats;
    previous: StatsPeriod;
    previousEvents?: CalendarEvent[];
    comparisonError?: string;
}
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function MeetingInsights({
    snap,
    events,
    stats,
    previous,
    previousEvents,
    comparisonError,
}: Props) {
    const { t, lang } = useI18n(snap);
    const ru = lang === 'ru';
    const label = insightLabels[lang];
    const [exporting, setExporting] = useState(false);
    const [message, setMessage] = useState('');
    const { workdayStartHour, workdayEndHour } = snap.settings;
    const workday = useMemo<StatsWorkday>(
        () => ({ workdayStartHour, workdayEndHour }),
        [workdayStartHour, workdayEndHour],
    );
    const insights = useMemo(
        () => meetingInsights(events, stats.period, workday),
        [events, stats.period, workday],
    );
    const comparison = useMemo(
        () =>
            previousEvents
                ? {
                      stats: meetingStats(previousEvents, previous, workday),
                      insights: meetingInsights(previousEvents, previous, workday),
                  }
                : undefined,
        [previousEvents, previous, workday],
    );
    const format = (minutes: number) => duration(Math.round(minutes), t);
    const signedTime = (minutes: number) => {
        const rounded = Math.round(minutes);
        const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
        return `${sign}${format(Math.abs(rounded))}`;
    };
    const previousRange = dateRange(new Date(previous.start), new Date(previous.end - 1), lang);
    const totalMeetingMinutes = insights.recurringMinutes + insights.singleMinutes;
    const recurringPercent = totalMeetingMinutes
        ? Math.round((insights.recurringMinutes * 100) / totalMeetingMinutes)
        : 0;

    async function download() {
        setExporting(true);
        setMessage('');
        try {
            if (await api.exportMeetingStats(insights.days)) setMessage(label.csvSaved);
        } catch (e) {
            setMessage(ipcMessage(e));
        } finally {
            setExporting(false);
        }
    }

    return (
        <section className='insights'>
            <div className='row insights-heading'>
                <h2 className='grow'>{label.title}</h2>
                <button
                    type='button'
                    className='btn compact'
                    disabled={exporting}
                    onClick={() => {
                        void download();
                    }}
                >
                    {label.exportCsv}
                </button>
            </div>
            <p className='hint'>{label.planned}</p>
            {message && (
                <p className='hint' role='status'>
                    {message}
                </p>
            )}

            <div className='st-card'>
                <h2>{label.comparison}</h2>
                <p className='hint'>{previousRange}</p>
                {comparison ? (
                    <div className='insights-metrics'>
                        <InsightMetric
                            label={label.busy}
                            value={format(stats.busyWorkHours * 60)}
                            detail={`${label.previous}: ${format(comparison.stats.busyWorkHours * 60)} · ${signed(Math.round((stats.shareOfWork - comparison.stats.shareOfWork) * 100))} ${label.pp}`}
                        />
                        <InsightMetric
                            label={label.meetings}
                            value={String(stats.meetings)}
                            detail={`${label.previous}: ${comparison.stats.meetings} · ${signed(stats.meetings - comparison.stats.meetings)}`}
                        />
                        <InsightMetric
                            label='Focus Time'
                            value={format(insights.focusMinutes)}
                            detail={`${label.previous}: ${format(comparison.insights.focusMinutes)} · ${signedTime(insights.focusMinutes - comparison.insights.focusMinutes)}`}
                        />
                    </div>
                ) : (
                    <p className='hint' role='status'>
                        {comparisonError
                            ? `${label.compareFailed}: ${comparisonError}`
                            : label.compareLoading}
                    </p>
                )}
            </div>

            <div className='st-card'>
                <h2>{label.heatmap}</h2>
                <p className='hint'>{label.heatmapHint}</p>
                <Heatmap values={insights.heatmap} ru={ru} />
            </div>
            <div className='st-card'>
                <h2>{label.recurringTitle}</h2>
                <div className='insights-split' aria-label={`${recurringPercent}%`}>
                    <div style={{ width: `${recurringPercent}%` }} />
                </div>
                <div className='insights-metrics two'>
                    <InsightMetric
                        label={label.recurring}
                        value={format(insights.recurringMinutes)}
                        detail={`${insights.recurringMeetings} · ${recurringPercent}%`}
                    />
                    <InsightMetric
                        label={label.oneOff}
                        value={format(insights.singleMinutes)}
                        detail={`${insights.singleMeetings} · ${totalMeetingMinutes ? 100 - recurringPercent : 0}%`}
                    />
                </div>
                <p className='hint'>{label.recurringHint}</p>
            </div>
            <div className='st-card'>
                <h2>{label.focusTitle}</h2>
                <div className='insights-metrics'>
                    <InsightMetric label={label.gaps} value={format(insights.focusMinutes)} />
                    <InsightMetric
                        label={label.longestGap}
                        value={format(insights.longestFocusMinutes)}
                    />
                    <InsightMetric label={label.noGap} value={String(insights.daysWithoutFocus)} />
                    <InsightMetric
                        label={label.shortBreak}
                        value={String(insights.shortTransitions)}
                    />
                    <InsightMetric
                        label={label.outside}
                        value={format(insights.outsideWorkMinutes)}
                    />
                    <InsightMetric
                        label={label.excluded}
                        value={String(insights.excludedAllDayDays)}
                    />
                </div>
                <p className='hint'>{label.focusHint}</p>
            </div>
            <InsightRecommendations
                stats={stats}
                insights={insights}
                recurringPercent={recurringPercent}
                ru={ru}
            />
        </section>
    );
}

function InsightMetric({
    label,
    value,
    detail,
}: {
    label: string;
    value: string;
    detail?: string;
}) {
    return (
        <div className='insights-metric'>
            <strong className='tnum'>{value}</strong>
            <span>{label}</span>
            {detail && <span className='hint'>{detail}</span>}
        </div>
    );
}
