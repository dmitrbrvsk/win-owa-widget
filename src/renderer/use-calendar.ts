import { useEffect, useMemo, useRef, useState } from 'react';

import { type CalendarCardSelection, calendarDayView, calendarView } from '../shared/calendar';
import { joinUrlForActions, startOfDay } from '../shared/events';
import { type CalendarMode } from '../shared/productivity';
import { searchEvents } from '../shared/search';
import { type WeekScale } from '../shared/timeline';
import { type CalendarEvent, type CalendarSelection, type Snapshot } from '../shared/types';

import { useCalendarEvents } from './account-controls';
import { api } from './api';
import { useCalendarPlanning } from './calendar-planning';
import { useFreeTime } from './free-time';
import { ipcMessage, useI18n, useNow } from './hooks';

export function useCalendar(snap: Snapshot) {
    const { t, lang } = useI18n(snap);
    const shownEvents = useCalendarEvents(snap);
    const now = useNow(15_000);
    const [mode, setMode] = useState<CalendarMode>('day');
    const [scale, setScale] = useState<WeekScale>('auto');
    const [palette, setPalette] = useState(false);
    const [day, setDay] = useState(() => startOfDay(new Date()));
    const planning = useCalendarPlanning(snap, day, now);
    const [card, setCard] = useState<CalendarCardSelection | null>(null);
    const [query, setQuery] = useState('');
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [activeHit, setActiveHit] = useState(0);
    const [message, setMessage] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const liveEvents = useRef(snap.events);
    useEffect(() => {
        liveEvents.current = snap.events;
    }, [snap.events]);

    useEffect(() => {
        let alive = true;
        const apply = (selection: CalendarSelection | null) => {
            if (!alive) return;
            const view = calendarView(selection, liveEvents.current, new Date());
            setDay(view.day);
            setMode('day');
            setCard(view.eventId ? { id: view.eventId, direct: true } : null);
            setAdvancedOpen(false);
            setQuery('');
        };
        const off = api.onCalendarSelection(apply);
        void api
            .getCalendarSelection()
            .then(apply)
            .catch((e) => alive && setMessage(ipcMessage(e)));
        return () => {
            alive = false;
            off();
        };
    }, []);

    useEffect(() => {
        const find = (event: KeyboardEvent) => {
            if (palette) return;
            if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyK') {
                event.preventDefault();
                setPalette(true);
            }
            if ((event.ctrlKey || event.metaKey) && event.code === 'KeyF') {
                event.preventDefault();
                input.current?.focus();
                input.current?.select();
            }
        };
        window.addEventListener('keydown', find);
        return () => window.removeEventListener('keydown', find);
    }, [palette]);

    useEffect(() => {
        if (!message) return;
        const timer = setTimeout(() => setMessage(''), 5000);
        return () => clearTimeout(timer);
    }, [message]);

    const { dayEvents, selected, selectedId } = useMemo(
        () => calendarDayView(day, shownEvents, snap.events, card),
        [day, shownEvents, snap.events, card],
    );
    const workday = {
        startHour: snap.settings.workdayStartHour,
        endHour: snap.settings.workdayEndHour,
    };
    const freeTime = useFreeTime(snap.settings.showFreeTime, snap.events, day, workday, now);
    const today = day.toDateString() === now.toDateString();
    const allDay = dayEvents.filter((event) => event.isAllDay);
    const results = useMemo(() => searchEvents(shownEvents, query, now), [shownEvents, query, now]);
    const activeIndex = Math.max(0, Math.min(activeHit, results.length - 1));
    const searchingText = !!query.trim();
    const searching = searchingText || advancedOpen;
    const chooseDay = (next: Date) => {
        setDay(next);
        setCard(null);
        setQuery('');
        setAdvancedOpen(false);
    };
    const open = (event: CalendarEvent) => {
        setMode('day');
        setDay(startOfDay(new Date(event.start)));
        setCard({ id: event.id, direct: false });
        setAdvancedOpen(false);
        setQuery('');
    };
    const join = (event: CalendarEvent) => {
        const url = joinUrlForActions(event);
        if (url) void api.openUrl(url).catch((e) => setMessage(ipcMessage(e)));
    };

    return {
        planning,
        lang,
        searching,
        mode,
        t,
        shownEvents,
        open,
        advancedOpen,
        setAdvancedOpen,
        searchingText,
        query,
        results,
        activeIndex,
        now,
        join,
        day,
        dayEvents,
        today,
        setMessage,
        allDay,
        selectedId,
        freeTime,
        workday,
        scale,
        selected,
        setCard,
        chooseDay,
        setMode,
        palette,
        setPalette,
        message,
        calendarHeader: {
            t,
            snap,
            query,
            setQuery,
            setActiveHit,
            results,
            activeIndex,
            open,
            input,
            advancedOpen,
            setAdvancedOpen,
            lang,
            setPalette,
            setMessage,
            chooseDay,
            day,
            mode,
            now,
            setMode,
            setCard,
            scale,
            setScale,
            dayEvents,
        },
    };
}
