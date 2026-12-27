import { useEffect, useMemo, useState } from 'react';

import { isEffectivelyCancelled, joinUrlForActions } from '../shared/events';
import { type Dict, type Lang } from '../shared/i18n';
import { type WorkHours } from '../shared/meeting-form';
import { meetingCopy } from '../shared/meeting-menu';
import {
    type CalendarEvent,
    type EventAttendee,
    type EventDetails,
    type RsvpAction,
    type Snapshot,
} from '../shared/types';

import { api, isBrowserDemo } from './api';
import { ipcMessage } from './hooks';
import { type ReplyMode } from './reply-panel';
import { isTextEntry } from './text-entry';
import { type ShowToast } from './toast';

// Exchange attendees do not have separate IDs; retain identity and distinguish repeated entries.
function keyedAttendees(attendees: EventAttendee[]) {
    const occurrences = new Map<string, number>();
    return attendees.map((attendee) => {
        const identity = JSON.stringify([attendee.email, attendee.name, attendee.kind]);
        const occurrence = occurrences.get(identity) ?? 0;
        occurrences.set(identity, occurrence + 1);
        return { attendee, key: `${identity}:${occurrence}` };
    });
}

export interface Props {
    hours?: WorkHours;
    account: string;
    snap?: Snapshot;
    now?: Date;
    event: CalendarEvent;
    /** The whole calendar: the card says when this meeting overlaps another. */
    events: CalendarEvent[];
    t: Dict;
    lang: Lang;
    onClose: () => void;
    onExpand?: () => void;
    onJoin: (e: CalendarEvent) => void;
    toast: ShowToast;
}

/** Escape is not the card's when a dialog is in front, or comes from a field whose text closing would throw away. */
function escapeClosesCard(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]'))
        return false;
    return !isTextEntry(e.target) || !e.target.closest('.detail');
}

export function useEventDetail({
    account,
    event,
    events,
    t,
    lang,
    onClose,
    onExpand,
    onJoin,
    toast,
}: Props) {
    // Keep local note drafts mounted, but never render a response for an earlier revision.
    const demoLocale = isBrowserDemo ? lang : undefined;
    const [loaded, setLoaded] = useState<{
        version?: string;
        locale?: Lang;
        details: EventDetails | null;
        previousText?: string;
    }>();
    const current =
        loaded && loaded.version === event.changeKey && loaded.locale === demoLocale
            ? loaded
            : undefined;
    const details = current?.details ?? null;
    const failed = current?.details === null;
    const [showAll, setShowAll] = useState(false);
    const [showAllOptional, setShowAllOptional] = useState(false);
    const [series, setSeries] = useState(false);
    const [notify, setNotify] = useState(true);
    const [busy, setBusy] = useState(false);
    const [reply, setReply] = useState<ReplyMode | null>(null);
    const link = joinUrlForActions(event);
    const cancelled = isEffectivelyCancelled(event);
    const canRespond = !!event.changeKey && !event.isOrganizer && !cancelled;

    useEffect(() => {
        let alive = true;
        const receive = (result: EventDetails | null) => {
            if (!alive) return;
            setLoaded((previous) => ({
                version: event.changeKey,
                locale: demoLocale,
                details: result,
                previousText:
                    !result && event.changeKey
                        ? (previous?.details?.bodyText ?? previous?.previousText)
                        : undefined,
            }));
        };
        api.getDetails(event.id)
            .then(receive)
            .catch(() => receive(null));
        return () => {
            alive = false;
        };
        // A new version of the meeting may have another description and other people.
    }, [event.id, event.changeKey, demoLocale]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => escapeClosesCard(e) && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const required = useMemo(
        () => keyedAttendees(details?.attendees.filter((a) => a.kind === 'required') ?? []),
        [details],
    );
    const optional = useMemo(
        () => keyedAttendees(details?.attendees.filter((a) => a.kind === 'optional') ?? []),
        [details],
    );
    const COLLAPSE = 6;
    const visible = useMemo(
        () => (showAll ? required : required.slice(0, COLLAPSE)),
        [required, showAll],
    );
    const visibleOptional = useMemo(
        () => (showAllOptional ? optional : optional.slice(0, COLLAPSE)),
        [optional, showAllOptional],
    );
    const body = details?.bodyText ?? '';

    /** Calls the meeting off. The question itself is a Windows dialog the main process opens. */
    async function callOff() {
        setBusy(true);
        try {
            const res = await api.cancelMeeting(event.id);
            toast(res.status === 'cancelled' ? t.cancelMeetingNote : t.cancelMeetingDone, 'done');
            if (res.status !== 'cancelled') onClose();
        } catch (e) {
            toast(`${t.cancelMeetingFailed}: ${ipcMessage(e)}`);
        } finally {
            setBusy(false);
        }
    }

    async function respond(action: RsvpAction) {
        setBusy(true);
        try {
            if (series || !notify) await api.respond(event.id, action, { series, notify });
            else await api.respond(event.id, action);
            toast(
                notify
                    ? t.answered
                    : lang === 'ru'
                      ? 'Ответ сохранен без письма'
                      : 'Saved without notifying the organizer',
                'done',
            );
        } catch (e) {
            toast(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }

    const copy = async (text: string) => {
        await api.copyText(text);
        toast(t.copied, 'done');
    };

    // Exactly what the native "Copy…" menu puts on the clipboard: a title kept as it came, with its
    // tabs and newlines, is pasted into a chat as several separate messages.
    const { link: clipLink, all: clipAll } = meetingCopy(event, lang);

    return {
        event,
        onClose,
        t,
        cancelled,
        onExpand,
        lang,
        link,
        onJoin,
        clipLink,
        copy,
        clipAll,
        account,
        details,
        toast,
        events,
        meetingActions: {
            onClose,
            event,
            busy,
            toast,
            lang,
            t,
            callOff,
            canRespond,
            series,
            setSeries,
            notify,
            setNotify,
            respond,
            reply,
            setReply,
            events,
        },
        meetingDescription: {
            previousText: current?.previousText,
            lang,
            failed,
            details,
            t,
            required,
            visible,
            COLLAPSE,
            setShowAll,
            showAll,
            optional,
            visibleOptional,
            setShowAllOptional,
            showAllOptional,
            body,
        },
    };
}
