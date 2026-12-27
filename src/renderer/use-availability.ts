import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { firstOpenWeek, weekStart, weekWindow } from '../shared/availability';
import { emailKey } from '../shared/email';
import { localPeople } from '../shared/meeting-form';
import {
    DEFAULT_SMART_PREFERENCES,
    smartMeetingPrefill,
    smartOptions,
    type SmartPreferences,
} from '../shared/smart-availability';
import { type AvailabilityRequest, type AvailabilityResult, type Snapshot } from '../shared/types';

import { api, isBrowserDemo } from './api';
import { useAvailabilityGrid } from './availability-grid';
import { ipcMessage, useI18n, useNow } from './hooks';
import { smartLabels } from './smart-availability-controls';
import { useFindTimeRequest } from './use-find-time-request';
import { useSmartAttendees } from './use-smart-attendees';

export function useAvailability(snap: Snapshot) {
    const { t, lang } = useI18n(snap);
    const now = useNow(60_000);
    const nowMs = now.getTime();

    const [prefs, setPrefs] = useState<SmartPreferences>(DEFAULT_SMART_PREFERENCES);
    const [duration, setDuration] = useState(60);
    const openWeek = () => firstOpenWeek(new Date(), snap.settings.workdayEndHour);
    const [week, setWeek] = useState(openWeek);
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
    const letter = useFindTimeRequest(attendees.load);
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
                smartMeetingPrefill(
                    selected,
                    attendees.lists.required,
                    attendees.lists.optional,
                    letter?.title,
                ),
            );
        } catch (e) {
            setCreateError(`${t.availCreateFailed}: ${ipcMessage(e)}`);
        }
    }

    const thisWeek = weekStart(now).getTime();
    const shiftWeek = (n: number) =>
        setWeek((w) => new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7 * n));

    return {
        t,
        attendees,
        letter,
        setDuration,
        setWeek,
        openWeek,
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
    };
}
