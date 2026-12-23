import { type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { dedupeEmails, emailKey, parseAddressList } from '../shared/email';
import { mergePeople } from '../shared/frequent';
import { invitationChecks } from '../shared/invitationChecks';
import { localPeople, type Slot, slotMinutes, slotRange } from '../shared/meetingForm';
import { allDayRange } from '../shared/meetingOptions';
import { type CreateMeetingInput, type CreateMeetingPrefill, type Snapshot } from '../shared/types';
import { MAX_MEETING_ATTENDEES } from '../shared/validate';

import { api } from './api';
import {
    emptyForm,
    type Form,
    formFromPrefill,
    originalMeeting,
    recurrenceOf,
} from './createFormState';
import { useFrequent } from './FrequentChips';
import { ipcMessage, useI18n } from './hooks';
import { useInvitationReview } from './InvitationReview';

const DONE_CLOSE_MS = 1800;

export type Phase = 'edit' | 'checking' | 'sending' | 'done';

export function useCreate(snap: Snapshot) {
    const locale = useI18n(snap);
    const { t, lang } = locale;
    const [form, updateForm] = useState<Form>(() => emptyForm());
    const [guestVersion, setGuestVersion] = useState(0);
    const resetGuests = () => setGuestVersion((v) => v + 1);
    const pristine = useRef(true);
    function setForm(update: SetStateAction<Form>) {
        pristine.current = false;
        updateForm(update);
    }
    const [phase, setPhase] = useState<Phase>('edit');
    const [error, setError] = useState<string | null>(null);
    const [note, setNote] = useState<string | null>(null);
    const [invited, setInvited] = useState(0);
    /** Which operation the "done" screen is reporting: creating a meeting or changing one. */
    const [done, setDone] = useState<'created' | 'updated'>('created');
    const [titleTouched, setTitleTouched] = useState(false);
    const [problems, setProblems] = useState<{ required?: string; optional?: string }>({});
    const sending = useRef(false);
    const epoch = useRef(0);
    const { ask, dialog, finish } = useInvitationReview(lang === 'ru', snap.selectedAccountId);
    useEffect(
        () => () => {
            epoch.current += 1;
        },
        [snap.selectedAccountId],
    );
    const titleRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        document.title = t.createMeeting;
    }, [t]);

    // The window starts from what it was opened with, and starts over if it is asked to while open.
    useEffect(() => {
        const opening = epoch.current;
        const isCurrent = () => pristine.current && epoch.current === opening;
        const apply = (p: CreateMeetingPrefill) => {
            epoch.current += 1;
            finish(false);
            setForm(formFromPrefill(p));
            resetGuests();
            setPhase('edit');
            setError(null);
            setNote(null);
            setProblems({});
            setTitleTouched(false);
            sending.current = false;
        };
        // An IPC reply can arrive after typing, an account switch or a newer pushed draft.
        const off = api.onCreatePrefill(apply);
        void api
            .getCreatePrefill()
            .then((p) => {
                if (p && isCurrent()) apply(p);
            })
            .catch((e: unknown) => {
                if (isCurrent()) setError(ipcMessage(e));
            });
        return off;
    }, [finish]);

    useEffect(() => titleRef.current?.focus(), []);

    // People met most come first while typing, and as one-click chips under the field.
    const frequent = useFrequent(snap.settings.privacyMode, lang, snap.selectedAccountId);
    const local = useMemo(
        () =>
            mergePeople(
                frequent.people,
                localPeople(
                    snap.events.filter(
                        (event) =>
                            !snap.selectedAccountId || event.accountId === snap.selectedAccountId,
                    ),
                ),
            ),
        [frequent.people, snap.events, snap.selectedAccountId],
    );
    const taken = useMemo(
        () => new Set([...form.required, ...form.optional].map(emailKey)),
        [form.required, form.optional],
    );
    const total = form.required.length + form.optional.length;

    const patch = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));
    const patchSlot = (next: Slot) => setForm((f) => ({ ...f, slot: next }));

    /** Adds addresses to one list; one that is already in the other list moves. Returns a message when the limit is hit. */
    function addPeople(kind: 'required' | 'optional', emails: string[]): string | null {
        const other = kind === 'required' ? 'optional' : 'required';
        const keys = new Set(emails.map(emailKey));
        const after =
            dedupeEmails([...form[kind], ...emails]).length +
            form[other].filter((e) => !keys.has(emailKey(e))).length;
        if (after > MAX_MEETING_ATTENDEES) return t.peopleTooMany(MAX_MEETING_ATTENDEES);
        setForm((f) => ({
            ...f,
            [kind]: dedupeEmails([...f[kind], ...emails]),
            [other]: f[other].filter((e) => !keys.has(emailKey(e))),
        }));
        setProblems({});
        return null;
    }

    const removePerson = (kind: 'required' | 'optional', email: string) =>
        setForm((f) => ({ ...f, [kind]: f[kind].filter((e) => e !== email) }));

    const range = useMemo(
        () => (form.isAllDay ? allDayRange(form.slot.date, form.lastDate) : slotRange(form.slot)),
        [form.isAllDay, form.slot, form.lastDate],
    );
    const minutes = slotMinutes(form.slot);
    const titleMissing = !form.title.trim();

    /** What would be sent, or why not. Text left in the recipient fields is taken along when it is an address. */
    const build = useCallback((): {
        input?: CreateMeetingInput;
        error?: string;
        problems?: typeof problems;
    } => {
        if (titleMissing) return { error: t.titleRequired };
        if (!range) return { error: t.timeInvalid };
        const lists = { required: form.required, optional: form.optional };
        const bad: typeof problems = {};
        for (const kind of ['required', 'optional'] as const) {
            const draft = kind === 'required' ? form.draftRequired : form.draftOptional;
            const parsed = parseAddressList(draft);
            if (parsed.invalid.length || (!parsed.addresses.length && parsed.hadText))
                bad[kind] = t.peopleBadAddress(parsed.invalid[0] ?? draft.trim().slice(0, 60));
            lists[kind] = dedupeEmails([...lists[kind], ...parsed.addresses]);
        }
        if (bad.required || bad.optional)
            return { error: bad.required ?? bad.optional, problems: bad };
        const { required } = lists;
        const optional = lists.optional.filter((e) =>
            required.every((r) => emailKey(r) !== emailKey(e)),
        );
        if (required.length + optional.length > MAX_MEETING_ATTENDEES)
            return { error: t.peopleTooMany(MAX_MEETING_ATTENDEES) };
        return {
            input: {
                isAllDay: form.isAllDay,
                showAs: form.showAs,
                isPrivate: form.isPrivate,
                title: form.title.trim(),
                start: range.start.toISOString(),
                end: range.end.toISOString(),
                requiredAttendees: required,
                optionalAttendees: optional,
                location: form.location.trim(),
                body: form.body,
                // "Plain text" on a formatted description is a change even when the words are the same.
                ...(form.agenda || form.formatted ? { agenda: form.agenda ?? [form.body] } : {}),
                recurrence: recurrenceOf(form),
            },
        };
    }, [form, range, t, titleMissing]);

    const submit = useCallback(async () => {
        if (sending.current || phase !== 'edit') return; // a double click sends once
        setError(null);
        setNote(null);
        setTitleTouched(true);
        const built = build();
        if (!built.input) {
            setError(built.error ?? null);
            setProblems(built.problems ?? {});
            if (titleMissing) titleRef.current?.focus();
            return;
        }
        setProblems({});
        sending.current = true;
        const revision = epoch.current;
        setPhase('checking');
        try {
            const warnings = await invitationChecks(
                built.input,
                snap,
                (req, source) => api.getAvailability(req, source),
                lang === 'ru',
                originalMeeting(form, snap.events),
            );
            if (epoch.current !== revision) return;
            if (warnings.length && !(await ask(warnings))) {
                setPhase('edit');
                return;
            }
            if (epoch.current !== revision) return;
            setPhase('sending');
            const res = form.editId
                ? await api.editMeeting({ ...built.input, id: form.editId }, form.editChangeKey)
                : await api.createMeeting(built.input, snap.selectedAccountId);
            if (epoch.current !== revision) return;
            if (res.status === 'cancelled') {
                setPhase('edit');
                setNote(t.createCancelledNote);
                return;
            }
            setInvited(res.invited);
            setDone(res.status === 'updated' ? 'updated' : 'created');
            setPhase('done');
            setTimeout(() => {
                if (epoch.current === revision) void api.closeWindow();
            }, DONE_CLOSE_MS);
        } catch (e) {
            if (epoch.current !== revision) return;
            setPhase('edit');
            setError(ipcMessage(e));
        } finally {
            if (epoch.current === revision) sending.current = false;
        }
    }, [ask, build, form, lang, phase, snap, t, titleMissing]);

    // Esc closes (a suggestion list that is open takes the first Esc); Ctrl+Enter sends.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (document.querySelector('dialog[open]')) return;
            if (e.key === 'Escape' && !e.defaultPrevented && phase === 'edit')
                void api.closeWindow();
            else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void submit();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [phase, submit]);

    const locked = phase !== 'edit';
    return {
        phase,
        done,
        t,
        invited,
        total,
        form,
        locked,
        build,
        minutes,
        setError,
        setProblems,
        patch,
        titleRef,
        titleTouched,
        titleMissing,
        setTitleTouched,
        lang,
        setForm,
        frequent,
        dialog,
        submit,
        locale,
        error,
        note,
        timeAndRecurrence: { form, lang, patch, t, patchSlot },
        guestVersion,
        resetGuests,
        meetingGuests: {
            t,
            snap,
            form,
            setForm,
            addPeople,
            removePerson,
            local,
            taken,
            locked,
            problems,
            frequent,
        },
    };
}
