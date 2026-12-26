// Free time search: who is free, tentative, busy or away across a week, and the best times for a meeting.
import { weekStart } from '../shared/availability';
import { localDateText } from '../shared/format';
import { type Lang } from '../shared/i18n';
import { DEFAULT_SMART_PREFERENCES } from '../shared/smart-availability';
import { type Snapshot } from '../shared/types';

import { AccountPicker } from './account-controls';
import { Alert } from './alert';
import { Grid, Legend, optionText } from './availability-table';
import { Icon } from './icons';
import { ParticipantGroups } from './participant-groups';
import { PeopleField } from './people-field';
import { ShareTime } from './share-time';
import { SmartAvailabilityControls, SmartDuration } from './smart-availability-controls';
import { SmartOptionPanel } from './smart-option-panel';
import { TeamPanel } from './team-panel';
import { useAvailability } from './use-availability';
import { WatchPanel } from './watch-panel';

/** "5–11 окт 2026" */
function weekLabel(start: Date, lang: Lang): string {
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const month = (d: Date) => localDateText(d, lang, 'monthShort').replace('.', '');
    return start.getMonth() === end.getMonth()
        ? `${start.getDate()}–${end.getDate()} ${month(end)} ${end.getFullYear()}`
        : `${start.getDate()} ${month(start)} – ${end.getDate()} ${month(end)} ${end.getFullYear()}`;
}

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

export function Availability({ snap }: { snap: Snapshot }) {
    const {
        t,
        attendees,
        setDuration,
        setWeek,
        setPrefs,
        accountsKey,
        lang,
        request,
        duration,
        weekends,
        prefs,
        error,
        run,
        l,
        local,
        setPickedStart,
        setCreateError,
        shiftWeek,
        week,
        thisWeek,
        setWeekends,
        loading,
        result,
        grid,
        selected,
        nowMs,
        todayMs,
        fromCalendar,
        options,
        createError,
        names,
        create,
    } = useAvailability(snap);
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
                            onAdd={(list, picked) => attendees.addPeople(role, list, picked)}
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
