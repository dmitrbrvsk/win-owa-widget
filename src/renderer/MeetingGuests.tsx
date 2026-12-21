import { PeopleChips } from './FrequentChips';
import { PeopleField } from './PeopleField';
import { type useCreate } from './useCreate';

export function MeetingGuests({
    t,
    snap,
    form,
    setForm,
    addPeople,
    removePerson,
    names,
    local,
    taken,
    locked,
    problems,
    frequent,
}: ReturnType<typeof useCreate>['meetingGuests']) {
    return (
        <>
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
        </>
    );
}
