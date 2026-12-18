import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { previousStatsPeriod } from '../shared/meetingInsights';
import { type StatsPeriod } from '../shared/stats';
import { type CalendarEvent, type StatsRequest } from '../shared/types';

import { api } from './api';
import { ipcMessage } from './hooks';

interface Request {
    key: string;
    source?: string;
    current: StatsRequest;
    previous: StatsRequest;
}
interface Data {
    key: string;
    events?: CalendarEvent[];
    previousEvents?: CalendarEvent[];
    error?: string;
    comparisonError?: string;
}
const requestFor = (p: StatsPeriod): StatsRequest => ({
    start: new Date(p.start).toISOString(),
    end: new Date(p.end).toISOString(),
});

/** Serial requests respect the main process gate. Every response is tagged with its period; an old
 * answer can never be rendered as a new month's figures, even during the debounce interval. */
export function useStatsData(period: StatsPeriod, demoLocale?: string, source?: string) {
    const previous = useMemo(() => previousStatsPeriod(period), [period]);
    const request = useMemo<Request>(
        () => ({
            key: `${period.start}:${period.end}:${previous.start}:${demoLocale ?? ''}:${source ?? ''}`,
            source,
            current: requestFor(period),
            previous: requestFor(previous),
        }),
        [period, previous, demoLocale, source],
    );
    const [data, setData] = useState<Data>();
    const [loadingKey, setLoadingKey] = useState<string>();
    const running = useRef(false);
    const queued = useRef<Request | undefined>(undefined);
    const live = useRef(true);
    useEffect(() => {
        live.current = true;
        return () => {
            live.current = false;
            queued.current = undefined;
        };
    }, []);
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- Stable callback drains a ref-backed queue recursively.
    const run = useCallback(async (req: Request) => {
        if (running.current) {
            queued.current = req;
            return;
        }
        running.current = true;
        setLoadingKey(req.key);
        let current: CalendarEvent[] | undefined;
        try {
            current = await api.getStatsEvents(req.current, req.source);
            if (!live.current || queued.current) return;
            setData({ key: req.key, events: current });
            try {
                const previousEvents = await api.getStatsEvents(req.previous, req.source);
                if (live.current && !queued.current)
                    setData({ key: req.key, events: current, previousEvents });
            } catch (e) {
                if (live.current && !queued.current)
                    setData({ key: req.key, events: current, comparisonError: ipcMessage(e) });
            }
        } catch (e) {
            if (live.current && !queued.current) setData({ key: req.key, error: ipcMessage(e) });
        } finally {
            running.current = false;
            const next = queued.current;
            queued.current = undefined;
            if (live.current) {
                if (next) void run(next);
                else setLoadingKey(undefined);
            }
        }
    }, []);
    useEffect(() => {
        const timer = setTimeout(() => {
            void run(request);
        }, 150);
        return () => clearTimeout(timer);
    }, [request, run]);
    const active = data?.key === request.key ? data : undefined;
    return {
        events: active?.events,
        previousEvents: active?.previousEvents,
        error: active?.error,
        comparisonError: active?.comparisonError,
        previous,
        loading: loadingKey === request.key || !active,
        reload: () => {
            void run(request);
        },
    };
}
