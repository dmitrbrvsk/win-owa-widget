import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
    activeMeetings,
    dayWrapUp,
    eventsOnDay,
    joinUrlForActions,
    nextMeetingGroup,
    pendingInvitations,
    sameDay,
    startOfDay,
} from '../shared/events';
import { invitationGroups } from '../shared/invitation-groups';
import { searchEvents } from '../shared/search';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import { useCalendarEvents } from './account-controls';
import { api } from './api';
import { useFreeTime } from './free-time';
import { useI18n, useNow } from './hooks';
import { isTextEntry } from './text-entry';
import { useToast } from './toast';
import { hasUnsavedInput } from './unsaved-input';

export function usePopup(snap: Snapshot) {
    const now = useNow(15_000);
    const { t, lang } = useI18n(snap);
    const shownEvents = useCalendarEvents(snap);
    const today = startOfDay(now);
    const [day, setDay] = useState(today);
    const [palette, setPalette] = useState(false);
    const [open, setOpen] = useState<CalendarEvent | null>(null);
    const [invitesOpen, setInvitesOpen] = useState(false);
    const { message: toastMsg, toast } = useToast();
    const [searching, setSearching] = useState(false);
    const [query, setQuery] = useState('');
    const [activeHit, setActiveHit] = useState(0);
    const searchInput = useRef<HTMLInputElement>(null);

    // A new day starts: follow it if the user was looking at "today".
    const [lastToday, setLastToday] = useState(today.getTime());
    if (today.getTime() !== lastToday) {
        if (day.getTime() === lastToday) setDay(today);
        setLastToday(today.getTime());
    }

    const closeSearch = useCallback(() => {
        setSearching(false);
        setQuery('');
        setActiveHit(0);
    }, []);

    // The popup hides on any click elsewhere, so a card with something unfinished in it must survive.
    const closeFinishedCard = useCallback(() => {
        if (hasUnsavedInput()) return false;
        setOpen(null);
        return true;
    }, []);

    // Reopened from the tray: close the search and the card and jump back to today.
    // An unfinished card stays, and so does the day behind it.
    useEffect(
        () =>
            api.onPopupShown(() => {
                if (closeFinishedCard()) setDay(startOfDay(new Date()));
                closeSearch();
            }),
        [closeFinishedCard, closeSearch],
    );

    useEffect(
        () =>
            api.onPaletteRequested(() => {
                closeFinishedCard();
                closeSearch();
                setPalette(true);
            }),
        [closeFinishedCard, closeSearch],
    );

    // Shows one meeting: its day, and its card on top.
    const showEvent = useCallback((e: CalendarEvent) => {
        setDay(startOfDay(new Date(e.start)));
        setOpen(e);
    }, []);

    // A notification about a meeting was clicked: show that meeting.
    const { events } = snap;
    if (snap.accounts && open && events.every((event) => event.id !== open.id)) setOpen(null);
    useEffect(
        () =>
            api.onOpenEvent((id) => {
                const e = events.find((x) => x.id === id);
                if (e) showEvent(e);
            }),
        [events, showEvent],
    );

    // Search: Ctrl+F or "/" opens it (also on a Russian layout, by the physical key), Esc closes and clears it.
    // While a card is open the keys belong to the card.
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            // Dialogs own the keyboard. Starting a background search unmounts the
            // favorites panel and would silently discard a note or letter.
            if (palette || ev.defaultPrevented || document.querySelector('dialog[open]')) return;
            if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.code === 'KeyK') {
                ev.preventDefault();
                setPalette(true);
                return;
            }
            if (open) return;
            if (ev.key === 'Escape' && searching) {
                ev.preventDefault();
                closeSearch();
                return;
            }
            if (isSearchShortcut(ev)) {
                ev.preventDefault();
                if (searching) {
                    searchInput.current?.focus();
                    searchInput.current?.select();
                } else setSearching(true);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, searching, closeSearch, palette]);

    // A card covers the field, so it must not keep the keyboard; back from the card the cursor is in the field again.
    useEffect(() => {
        if (open) searchInput.current?.blur();
        else searchInput.current?.focus();
    }, [open]);

    const join = useCallback((e: CalendarEvent) => {
        const url = joinUrlForActions(e);
        if (url) void api.openUrl(url);
    }, []);

    const results = useMemo(
        () => (searching ? searchEvents(shownEvents, query, now) : []),
        [searching, shownEvents, query, now],
    );
    const activeIndex = Math.min(activeHit, Math.max(0, results.length - 1));
    const dayEvents = useMemo(() => eventsOnDay(shownEvents, day), [shownEvents, day]);
    const allDay = dayEvents.filter((e) => e.isAllDay);
    const invites = useMemo(
        () => invitationGroups(pendingInvitations(shownEvents, now), (e) => e),
        [shownEvents, now],
    );
    const isToday = sameDay(day, today);
    const workday = {
        startHour: snap.settings.workdayStartHour,
        endHour: snap.settings.workdayEndHour,
    };
    const freeTime = useFreeTime(snap.settings.showFreeTime, snap.events, day, workday, now);

    const live = activeMeetings(shownEvents, now);
    const next = nextMeetingGroup(shownEvents, now);
    const bannerEvent =
        live.find((e) => joinUrlForActions(e)) ??
        live[0] ??
        next.find((e) => joinUrlForActions(e)) ??
        next[0];

    const { sync } = snap;
    const ago = sync.lastSuccess
        ? Math.floor((now.getTime() - Date.parse(sync.lastSuccess)) / 60_000)
        : undefined;

    return {
        palette,
        now,
        setPalette,
        toast,
        showEvent,
        open,
        day,
        shownEvents,
        t,
        lang,
        setOpen,
        join,
        toastMsg,
        popupHeader: {
            searching,
            query,
            setQuery,
            setActiveHit,
            closeSearch,
            results,
            activeIndex,
            showEvent,
            searchInput,
            t,
            snap,
            setPalette,
            setSearching,
            setDay,
            day,
            today,
            lang,
        },
        popupSchedule: {
            snap,
            t,
            toast,
            searching,
            shownEvents,
            lang,
            showEvent,
            query,
            results,
            activeIndex,
            now,
            join,
            invites,
            setInvitesOpen,
            invitesOpen,
            setOpen,
            isToday,
            bannerEvent,
            wrapUp: isToday ? dayWrapUp(shownEvents, now) : undefined,
            setDay,
            day,
            allDay,
            freeTime,
            workday,
            dayEvents,
        },
        popupFooter: { sync, t, snap, toast, day, ago },
    };
}

function isSearchShortcut(ev: KeyboardEvent) {
    const plain = !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    const find = (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && ev.code === 'KeyF';
    const slash =
        plain &&
        !isTextEntry(ev.target) &&
        (ev.key === '/' || (ev.code === 'Slash' && !ev.shiftKey));
    return find || slash;
}
