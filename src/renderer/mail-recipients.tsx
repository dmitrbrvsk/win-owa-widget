import { Fragment, useMemo, useState } from 'react';

import { emailKey } from '../shared/email';
import { mergePeople } from '../shared/frequent';
import { MAIL_WINDOW_RECIPIENTS } from '../shared/mail-fields';
import { addRecipients, type RecipientBox, type Recipients } from '../shared/mail-recipient-input';
import { localPeople } from '../shared/meeting-form';
import { type Snapshot } from '../shared/types';

import { useFrequent } from './frequent-chips';
import { useI18n } from './hooks';
import { PeopleField } from './people-field';

/** "To", "Cc" and "Bcc" with the same suggestions as the meeting form: people met, then the directory. */
export function MailRecipients({
    snap,
    en,
    value,
    disabled,
    onChange,
}: {
    snap: Snapshot;
    en: boolean;
    value: Recipients;
    disabled: boolean;
    onChange: (update: (old: Recipients) => Recipients) => void;
}) {
    const { t, lang } = useI18n(snap);
    const source = snap.selectedAccountId;
    const frequent = useFrequent(snap.settings.privacyMode, lang, source);
    const local = useMemo(
        () =>
            mergePeople(
                frequent.people,
                localPeople(snap.events.filter((e) => !source || e.accountId === source)),
            ),
        [frequent.people, snap.events, source],
    );
    const taken = useMemo(
        () => new Set([...value.to, ...value.cc, ...value.bcc].map(emailKey)),
        [value.to, value.cc, value.bcc],
    );
    const [hidden, setHidden] = useState(false);
    // A hidden copy is rare, so its field waits to be asked for.
    const showHidden = hidden || value.bcc.length > 0 || value.bccDraft !== '';
    const [names, setNames] = useState<Record<string, string>>({});

    // Updates, not values: the field adds an address and clears its text in the same event.
    function add(box: RecipientBox, emails: string[], picked?: Record<string, string>) {
        if (!addRecipients(value, box, emails)) return t.peopleTooMany(MAIL_WINDOW_RECIPIENTS);
        onChange((old) => addRecipients(old, box, emails) ?? old);
        if (picked) setNames((old) => ({ ...old, ...picked }));
        return null;
    }

    const boxes = [
        ['to', en ? 'To' : 'Кому'],
        ['cc', en ? 'Cc' : 'Копия'],
        ...(showHidden ? [['bcc', en ? 'Bcc' : 'Скрытая копия'] as const] : []),
    ] as const;
    const fields = boxes.map(([box, label]) => (
        <div className='mail-people' key={box}>
            <span>{label}</span>
            <PeopleField
                source={source}
                label={label}
                t={t}
                values={value[box]}
                draft={value[`${box}Draft`]}
                onDraft={(text) => onChange((old) => ({ ...old, [`${box}Draft`]: text }))}
                onAdd={(emails, picked) => add(box, emails, picked)}
                onRemove={(email) =>
                    onChange((old) => ({ ...old, [box]: old[box].filter((e) => e !== email) }))
                }
                names={names}
                local={local}
                taken={taken}
                disabled={disabled}
            />
        </div>
    ));
    return (
        <Fragment>
            {fields}
            {!showHidden && (
                <button
                    type='button'
                    className='btn mail-add-bcc'
                    disabled={disabled}
                    onClick={() => setHidden(true)}
                >
                    {en ? 'Add Bcc' : 'Скрытая копия'}
                </button>
            )}
        </Fragment>
    );
}
