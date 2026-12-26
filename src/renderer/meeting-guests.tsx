import { useState } from 'react';

import { PeopleChips } from './frequent-chips';
import { PeopleField } from './people-field';
import { type useCreate } from './use-create';

export function MeetingGuests({
    t,
    snap,
    form,
    setForm,
    addPeople: addAddresses,
    removePerson,
    local,
    taken,
    locked,
    problems,
    frequent,
}: ReturnType<typeof useCreate>['meetingGuests']) {
    const [names, setNames] = useState<Record<string, string>>({});
    function addPeople(
        kind: 'required' | 'optional',
        emails: string[],
        picked?: Record<string, string>,
    ) {
        const error = addAddresses(kind, emails);
        if (!error && picked) setNames((n) => ({ ...n, ...picked }));
        return error;
    }
    return (
        <>
            <div className='form-row'>
                <span className='form-label'>{t.fieldRequiredPeople}</span>
                <PeopleField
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
