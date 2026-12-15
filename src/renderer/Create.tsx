import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { dedupeEmails, emailKey, parseAddressList } from '../shared/email';
import { duration } from '../shared/format';
import { mergePeople } from '../shared/frequent';
import { invitationChecks } from '../shared/invitationChecks';
import {
    dateText,
    endsNextDay,
    localPeople,
    QUICK_DURATIONS,
    type Slot,
    slotMinutes,
    slotRange,
    withDuration,
    withEnd,
    withStart,
} from '../shared/meetingForm';
import {
    type CreateMeetingInput,
    type CreateMeetingPrefill,
    type RecurrenceKind,
    type Snapshot,
} from '../shared/types';
import { MAX_MEETING_ATTENDEES, MAX_MEETING_BODY, MAX_OCCURRENCES } from '../shared/validate';

import { AccountPicker } from './AccountControls';
import { Alert } from './Alert';
import { api } from './api';
import { Conference } from './Conference';
import { PeopleChips, PlaceChips, useFrequent } from './FrequentChips';
import { ipcMessage, useI18n } from './hooks';
import { Icon } from './icons';
import { useInvitationReview } from './InvitationReview';
import { MeetingTemplates } from './MeetingTemplates';
import { PeopleField } from './PeopleField';
import { emptyForm, type Form, formFromPrefill, recurrenceOf, REPEATS } from './scheduleFormState';

// Exchange keeps a subject and a location to 255 characters; the form stops there.
// (The main process accepts up to 500 and refuses more, it never shortens anything silently.)
const FIELD_MAX = 255;
const DONE_CLOSE_MS = 1800;

type Phase = 'edit' | 'checking' | 'sending' | 'done';

function submitCaption(
    { lang, t }: ReturnType<typeof useI18n>,
    phase: Phase,
    edit: boolean,
    invites: boolean,
) {
    if (phase === 'checking') return lang === 'ru' ? 'Проверяю…' : 'Checking…';
    if (phase === 'sending') return t.sendingMeeting;
    if (edit) return invites ? t.editSend : t.editSave;
    return invites ? t.sendInvitations : t.saveMeeting;
}

export function Create({ snap }: { snap: Snapshot }) {
    const locale = useI18n(snap);
    const { t, lang } = locale;
    const [form, setForm] = useState<Form>(() => emptyForm());
    const [phase, setPhase] = useState<Phase>('edit');
    const [error, setError] = useState<string | null>(null);
    const [note, setNote] = useState<string | null>(null);
    const [invited, setInvited] = useState(0);
    /** Which operation the "done" screen is reporting: creating a meeting or changing one. */
    const [done, setDone] = useState<'created' | 'updated'>('created');
    const [titleTouched, setTitleTouched] = useState(false);
    const [problems, setProblems] = useState<{ required?: string; optional?: string }>({});
    const [names, setNames] = useState<Record<string, string>>({});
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
        let alive = true;
        const apply = (p: CreateMeetingPrefill) => {
            epoch.current += 1;
            finish(false);
            setForm(formFromPrefill(p));
            setPhase('edit');
            setError(null);
            setNote(null);
            setProblems({});
            setTitleTouched(false);
            sending.current = false;
        };
        void api.getCreatePrefill().then((p) => alive && p && apply(p));
        const off = api.onCreatePrefill(apply);
        return () => {
            alive = false;
            off();
        };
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
    function addPeople(
        kind: 'required' | 'optional',
        emails: string[],
        picked?: Record<string, string>,
    ): string | null {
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
        if (picked) setNames((n) => ({ ...n, ...picked }));
        setProblems({});
        return null;
    }

    const removePerson = (kind: 'required' | 'optional', email: string) =>
        setForm((f) => ({ ...f, [kind]: f[kind].filter((e) => e !== email) }));

    const range = useMemo(() => slotRange(form.slot), [form.slot]);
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
        const optional = lists.optional.filter(
            (e) => !required.some((r) => emailKey(r) === emailKey(e)),
        );
        if (required.length + optional.length > MAX_MEETING_ATTENDEES)
            return { error: t.peopleTooMany(MAX_MEETING_ATTENDEES) };
        return {
            input: {
                title: form.title.trim(),
                start: range.start.toISOString(),
                end: range.end.toISOString(),
                requiredAttendees: required,
                optionalAttendees: optional,
                location: form.location.trim(),
                body: form.body,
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
    }, [ask, build, form.editChangeKey, form.editId, lang, phase, snap, t, titleMissing]);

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

    if (phase === 'done') {
        return (
            <div className='create'>
                <div className='create-done' role='status'>
                    <span className='done-icon'>
                        <Icon name='check' size={30} weight={2.2} />
                    </span>
                    <h1>{done === 'updated' ? t.editDone : t.createdTitle}</h1>
                    <p className='sec'>
                        {done === 'updated'
                            ? invited > 0
                                ? t.editDoneInvited(invited)
                                : t.editDone
                            : invited > 0
                              ? t.createdInvited(invited)
                              : t.createdSaved}
                    </p>
                    <button
                        type='button'
                        className='btn'
                        onClick={() => {
                            void api.closeWindow();
                        }}
                    >
                        {t.close}
                    </button>
                </div>
            </div>
        );
    }

    const locked = phase !== 'edit';
    const withInvitations =
        total > 0 ||
        !!parseAddressList(`${form.draftRequired} ${form.draftOptional}`).addresses.length;
    const lengthText = minutes === null ? null : t.lengthIs(duration(minutes, t));

    return (
        <div className='create'>
            <form
                className='create-scroll'
                // Enter in a field never sends (Ctrl+Enter and the button do): a stray Enter must not save a meeting.
                onSubmit={(e) => e.preventDefault()}
                noValidate={true}
            >
                <fieldset disabled={locked} className='create-fields'>
                    <h1>{form.editId ? t.editTitle : t.createMeeting}</h1>
                    <AccountPicker snap={snap} fixed={!!form.editId || locked} />
                    {!form.editId && (
                        <MeetingTemplates
                            key={snap.participantGroups.account}
                            snap={snap}
                            getDraft={(name) => {
                                const built = build();
                                if (!built.input || !minutes) {
                                    setError(built.error ?? t.timeInvalid);
                                    if (built.problems) setProblems(built.problems);
                                    return null;
                                }
                                const {
                                    title,
                                    requiredAttendees,
                                    optionalAttendees,
                                    location,
                                    body,
                                } = built.input;
                                return {
                                    name,
                                    title,
                                    duration: minutes,
                                    requiredAttendees,
                                    optionalAttendees,
                                    location,
                                    body,
                                };
                            }}
                            onApply={(template) => {
                                patch({
                                    title: template.title,
                                    required: template.requiredAttendees,
                                    optional: template.optionalAttendees,
                                    draftRequired: '',
                                    draftOptional: '',
                                    location: template.location,
                                    body: template.body,
                                    slot: withDuration(form.slot, template.duration),
                                    repeat: 'none',
                                });
                                setError(null);
                                setProblems({});
                            }}
                        />
                    )}

                    <div className='form-row'>
                        <label htmlFor='cm-title'>{t.fieldTitle}</label>
                        <input
                            id='cm-title'
                            ref={titleRef}
                            className={`field wide${titleTouched && titleMissing ? ' bad' : ''}`}
                            value={form.title}
                            maxLength={FIELD_MAX}
                            placeholder={t.titlePlaceholder}
                            autoComplete='off'
                            aria-invalid={titleTouched && titleMissing}
                            onChange={(e) => patch({ title: e.target.value })}
                            onBlur={() => setTitleTouched(true)}
                        />
                    </div>

                    <div className='form-row'>
                        <span className='form-label'>{t.fieldWhen}</span>
                        <div className='when'>
                            <div className='when-inputs'>
                                <input
                                    type='date'
                                    className='field date'
                                    aria-label={t.fieldDate}
                                    value={form.slot.date}
                                    min={dateText(new Date())}
                                    onChange={(e) =>
                                        e.target.value &&
                                        patchSlot({ ...form.slot, date: e.target.value })
                                    }
                                />
                                <input
                                    type='time'
                                    className='field time'
                                    aria-label={t.timeStart}
                                    value={form.slot.start}
                                    onChange={(e) =>
                                        patchSlot(withStart(form.slot, e.target.value))
                                    }
                                />
                                <span className='sec' aria-hidden='true'>
                                    –
                                </span>
                                <input
                                    type='time'
                                    className='field time'
                                    aria-label={t.timeEnd}
                                    value={form.slot.end}
                                    onChange={(e) => patchSlot(withEnd(form.slot, e.target.value))}
                                />
                            </div>
                            <div className='when-extra'>
                                <div className='quick'>
                                    {QUICK_DURATIONS.map((m) => (
                                        <button
                                            type='button'
                                            key={m}
                                            className={`btn compact${minutes === m ? ' on' : ''}`}
                                            title={t.quickDurationTitle(m)}
                                            onClick={() => patchSlot(withDuration(form.slot, m))}
                                        >
                                            {t.quickDuration(m)}
                                        </button>
                                    ))}
                                </div>
                                <span
                                    className={`msg${range ? ' sec' : ' bad'}`}
                                    role={range ? undefined : 'alert'}
                                >
                                    {range
                                        ? `${lengthText}${endsNextDay(form.slot) ? ` · ${t.endsNextDay}` : ''}`
                                        : t.timeInvalid}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* A series is only offered for a new meeting: changing one occurrence of an existing series
              is a different request, and offering it here would promise something the window cannot do. */}
                    {!form.editId && (
                        <div className='form-row'>
                            <span className='form-label'>{t.fieldRepeat}</span>
                            <div className='repeat'>
                                <select
                                    className='field'
                                    aria-label={t.fieldRepeat}
                                    value={form.repeat}
                                    onChange={(e) =>
                                        patch({ repeat: e.target.value as RecurrenceKind })
                                    }
                                >
                                    {REPEATS.map((r) => (
                                        <option key={r} value={r}>
                                            {t.repeatName(
                                                r,
                                                new Date(`${form.slot.date}T12:00:00`),
                                            )}
                                        </option>
                                    ))}
                                </select>
                                {form.repeat !== 'none' && (
                                    <div className='repeat-end'>
                                        <select
                                            className='field'
                                            aria-label={t.repeatEnds}
                                            value={form.endKind}
                                            onChange={(e) =>
                                                patch({
                                                    endKind: e.target.value as 'count' | 'until',
                                                })
                                            }
                                        >
                                            <option value='count'>{t.repeatTimes}</option>
                                            <option value='until'>{t.repeatUntil}</option>
                                        </select>
                                        {form.endKind === 'count' ? (
                                            <input
                                                type='number'
                                                className='field repeat-count'
                                                min={1}
                                                max={MAX_OCCURRENCES}
                                                aria-label={t.repeatTimes}
                                                value={form.count}
                                                onChange={(e) =>
                                                    patch({
                                                        count: Math.min(
                                                            MAX_OCCURRENCES,
                                                            Math.max(
                                                                1,
                                                                Math.trunc(
                                                                    Number(e.target.value) || 1,
                                                                ),
                                                            ),
                                                        ),
                                                    })
                                                }
                                            />
                                        ) : (
                                            <input
                                                type='date'
                                                className='field date'
                                                aria-label={t.repeatUntil}
                                                min={form.slot.date}
                                                value={form.until}
                                                onChange={(e) =>
                                                    e.target.value &&
                                                    patch({ until: e.target.value })
                                                }
                                            />
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                    {form.editId && form.editRecurring && (
                        <div className='form-row tight'>
                            <span className='form-label' />
                            <span className='hint'>{t.editSeriesHint}</span>
                        </div>
                    )}

                    <div className='form-row'>
                        <span className='form-label'>{t.fieldRequiredPeople}</span>
                        <PeopleField
                            key={snap.selectedAccountId}
                            source={snap.selectedAccountId}
                            label={t.fieldRequiredPeople}
                            t={t}
                            values={form.required}
                            draft={form.draftRequired}
                            onDraft={(draftRequired) => setForm((f) => ({ ...f, draftRequired }))}
                            onAdd={(emails, picked) => addPeople('required', emails, picked)}
                            onRemove={(e) => removePerson('required', e)}
                            names={names}
                            local={local}
                            taken={taken}
                            disabled={locked}
                            problem={problems.required}
                        />
                    </div>
                    <PeopleChips
                        people={frequent.people}
                        taken={taken}
                        t={t}
                        onAdd={(p) => addPeople('required', [p.email], { [p.email]: p.name })}
                    />

                    <div className='form-row'>
                        <span className='form-label'>{t.fieldOptionalPeople}</span>
                        <PeopleField
                            key={snap.selectedAccountId}
                            source={snap.selectedAccountId}
                            label={t.fieldOptionalPeople}
                            t={t}
                            values={form.optional}
                            draft={form.draftOptional}
                            onDraft={(draftOptional) => setForm((f) => ({ ...f, draftOptional }))}
                            onAdd={(emails, picked) => addPeople('optional', emails, picked)}
                            onRemove={(e) => removePerson('optional', e)}
                            names={names}
                            local={local}
                            taken={taken}
                            disabled={locked}
                            problem={problems.optional}
                        />
                    </div>
                    <div className='form-row tight'>
                        <span />
                        <span className='hint'>{t.peopleHint}</span>
                    </div>

                    <div className='form-row'>
                        <label htmlFor='cm-location'>{t.fieldLocation}</label>
                        <input
                            id='cm-location'
                            className='field wide'
                            value={form.location}
                            maxLength={FIELD_MAX}
                            placeholder={t.locationPlaceholder}
                            autoComplete='off'
                            onChange={(e) => patch({ location: e.target.value })}
                        />
                    </div>
                    <Conference
                        key={JSON.stringify([snap.selectedAccountId, form.editId])}
                        source={snap.selectedAccountId}
                        ru={lang === 'ru'}
                        demo={snap.demo}
                        location={form.location}
                        body={form.body}
                        insert={(url) =>
                            setForm((draft) => {
                                if (draft.body.includes(url) || draft.location.includes(url))
                                    return draft;
                                if (!draft.location && url.length <= FIELD_MAX)
                                    return { ...draft, location: url };
                                return {
                                    ...draft,
                                    body: [url, draft.body].filter(Boolean).join('\n\n'),
                                };
                            })
                        }
                    />
                    <PlaceChips
                        places={frequent.places}
                        location={form.location}
                        t={t}
                        onPick={(place) => patch({ location: place.slice(0, FIELD_MAX) })}
                    />

                    <div className='form-row'>
                        <label htmlFor='cm-body'>{t.fieldBody}</label>
                        <textarea
                            id='cm-body'
                            className='field wide body'
                            rows={6}
                            value={form.body}
                            aria-describedby={form.bodyTruncated ? 'cm-body-limit' : undefined}
                            maxLength={MAX_MEETING_BODY}
                            placeholder={t.bodyPlaceholder}
                            onChange={(e) => patch({ body: e.target.value })}
                        />
                        {form.bodyTruncated && (
                            <p className='hint' id='cm-body-limit' role='status'>
                                {t.duplicateBodyTruncated(MAX_MEETING_BODY)}
                            </p>
                        )}
                    </div>
                </fieldset>
            </form>

            {dialog}
            <div className='create-foot'>
                <div className='row' style={{ gap: 8 }}>
                    <button
                        type='button'
                        className='btn primary'
                        disabled={locked}
                        onClick={() => {
                            void submit();
                        }}
                    >
                        {locked ? <span className='spin on-accent' /> : null}
                        {submitCaption(locale, phase, !!form.editId, withInvitations)}
                    </button>
                    <button
                        type='button'
                        className='btn'
                        disabled={locked}
                        onClick={() => {
                            void api.closeWindow();
                        }}
                    >
                        {t.cancel}
                    </button>
                </div>
                <div className='foot-msg'>
                    {error && <Alert title={error} />}
                    {!error && note && (
                        <div className='msg sec' role='status'>
                            {note}
                        </div>
                    )}
                    {!error && !note && withInvitations && (
                        <div className='hint'>{t.confirmNote}</div>
                    )}
                </div>
            </div>
        </div>
    );
}
