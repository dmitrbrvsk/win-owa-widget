import { addDays, isAwaitingResponse } from '../shared/events';
import { range } from '../shared/format';
import { invitationImpact } from '../shared/invitation-impact';
import { canSuggestFocus } from '../shared/productivity';
import { type CalendarEvent, type EventDetails, type Snapshot } from '../shared/types';

export function InvitationImpact({
    event,
    snap,
    details,
    ru,
    now,
}: {
    event: CalendarEvent;
    snap: Snapshot;
    details: EventDetails | null;
    ru: boolean;
    now: Date;
}) {
    const { settings, events } = snap;
    if (settings.privacyMode || !isAwaitingResponse(event, now)) return null;
    const fresh = (day: Date) =>
        (snap.accounts?.length ? snap.accounts : [snap.sync]).every((sync) =>
            canSuggestFocus(day, now, sync, snap.demo, settings.syncIntervalMinutes),
        );
    if (!fresh(new Date(event.start)))
        return (
            <p className='hint'>
                {ru
                    ? 'Обновите календари для оценки нагрузки.'
                    : 'Refresh calendars to estimate workload.'}
            </p>
        );
    const impact = invitationImpact(
        event,
        events,
        { startHour: settings.workdayStartHour, endHour: settings.workdayEndHour },
        now,
    );
    if (!impact) return null;
    const { monday } = impact;
    const min = ru ? 'мин' : 'min';
    const flags = warnings(details, impact, ru);
    return (
        <ImpactView
            impact={impact}
            flags={flags}
            ru={ru}
            min={min}
            showWeek={fresh(monday) && fresh(addDays(monday, 4))}
        />
    );
}
type Impact = NonNullable<ReturnType<typeof invitationImpact>>;
function warnings(details: EventDetails | null, impact: Impact, ru: boolean) {
    const optional =
        details?.self &&
        details.attendees.some(
            (a) => a.kind === 'optional' && a.email?.toLowerCase() === details.self?.toLowerCase(),
        );
    const min = ru ? 'мин' : 'min';
    return [
        optional && (ru ? 'Участие необязательно' : 'Optional attendance'),
        details &&
            !details.bodyText?.trim() &&
            !details.agenda?.length &&
            (ru ? 'Нет описания' : 'No description'),
        impact.lunch && (ru ? 'В обеденный перерыв' : 'Over lunch'),
        impact.outside && (ru ? 'Вне рабочих часов' : 'Outside work hours'),
        impact.stretch && `${(ru ? 'Без перерыва ' : 'Back to back ') + impact.stretch} ${min}`,
    ].filter(Boolean);
}
function ImpactView({
    impact,
    flags,
    ru,
    min,
    showWeek,
}: {
    impact: Impact;
    flags: ReturnType<typeof warnings>;
    ru: boolean;
    min: string;
    showWeek: boolean;
}) {
    const { before, after, split, alternative, week } = impact;
    return (
        <section
            className='productivity-card'
            aria-label={ru ? 'Оценка приглашения' : 'Invitation impact'}
        >
            <strong>
                {ru ? 'Если принять' : 'If accepted'} · {before}% → {after}%
            </strong>
            <div className='hint'>
                {ru ? 'Занятость рабочего дня' : 'Workday load'}
                {showWeek && `${(ru ? ' · Пн–Пт ' : ' · Mon–Fri ') + week[0]}% → ${week[1]}%`}
            </div>
            {split && (
                <div>
                    {ru ? 'Свободное окно' : 'Free block'} {split.total} {min} → {split.left} +{' '}
                    {split.right} {min}
                </div>
            )}
            {alternative && split && (
                <div className='hint'>
                    {range(alternative.start, alternative.end, ru ? 'ru' : 'en')} ·{' '}
                    {ru ? 'в вашем календаре останется' : 'would preserve'}{' '}
                    {split.left + split.right} {min}.{' '}
                    {ru ? 'Занятость коллег не проверена.' : 'Guests not checked.'}
                </div>
            )}
            {flags.length > 0 && <div>{flags.join(' · ')}</div>}
        </section>
    );
}
