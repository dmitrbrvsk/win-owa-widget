import { parseAddressList } from '../shared/email';
import { withDuration } from '../shared/meeting-form';
import { type Snapshot } from '../shared/types';
import { MAX_MEETING_BODY } from '../shared/validate';

import { AccountPicker } from './account-controls';
import { AgendaEditor } from './agenda-editor';
import { Alert } from './alert';
import { api } from './api';
import { Conference } from './conference';
import { PlaceChips } from './frequent-chips';
import { type useI18n } from './hooks';
import { Icon } from './icons';
import { MeetingGuests } from './meeting-guests';
import { MeetingOptionsFields } from './meeting-options-fields';
import { MeetingTemplates } from './meeting-templates';
import { SeriesPlanner } from './series-planner';
import { TimeAndRecurrence } from './time-and-recurrence';
import { type Phase, useCreate } from './use-create';

// Exchange keeps a subject and a location to 255 characters; the form stops there.
// (The main process accepts up to 500 and refuses more, it never shortens anything silently.)
const FIELD_MAX = 255;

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
    const {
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
        timeAndRecurrence,
        meetingGuests,
        guestVersion,
        resetGuests,
    } = useCreate(snap);
    if (phase === 'done') return <MeetingSaved t={t} done={done} invited={invited} />;
    const withInvitations =
        total > 0 ||
        !!parseAddressList(`${form.draftRequired} ${form.draftOptional}`).addresses.length;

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
                    {!form.editId && !form.isAllDay && (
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
                                resetGuests();
                                patch({
                                    title: template.title,
                                    required: template.requiredAttendees,
                                    optional: template.optionalAttendees,
                                    draftRequired: '',
                                    draftOptional: '',
                                    location: template.location,
                                    body: template.body,
                                    agenda: undefined,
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

                    <TimeAndRecurrence {...timeAndRecurrence} />
                    <SeriesPlanner
                        form={form}
                        snap={snap}
                        ru={lang === 'ru'}
                        apply={(slot) => patch({ slot, lastDate: slot.date })}
                    />

                    <MeetingGuests
                        key={JSON.stringify([snap.selectedAccountId, guestVersion])}
                        {...meetingGuests}
                    />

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
                    <PlaceChips
                        places={frequent.places}
                        location={form.location}
                        t={t}
                        onPick={(place) => patch({ location: place.slice(0, FIELD_MAX) })}
                    />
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
                                    agenda: draft.agenda
                                        ? [
                                              url,
                                              { tag: 'br', children: [] },
                                              { tag: 'br', children: [] },
                                              ...draft.agenda,
                                          ]
                                        : undefined,
                                    body: [url, draft.body].filter(Boolean).join('\n\n'),
                                };
                            })
                        }
                    />

                    <div className='form-row'>
                        <label htmlFor='cm-body'>{t.fieldBody}</label>
                        <AgendaEditor form={form} lang={lang} patch={patch} t={t} locked={locked} />
                        {form.bodyTruncated && (
                            <p className='hint' id='cm-body-limit' role='status'>
                                {t.duplicateBodyTruncated(MAX_MEETING_BODY)}
                            </p>
                        )}
                    </div>
                    <MeetingOptionsFields
                        value={form}
                        date={form.slot.date}
                        lang={lang}
                        onChange={patch}
                    />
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

function MeetingSaved({
    t,
    done,
    invited,
}: Pick<ReturnType<typeof useCreate>, 't' | 'done' | 'invited'>) {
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
