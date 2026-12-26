import { useMemo, useState } from 'react';

import { type Colleague, personalRoom } from '../shared/colleagues';
import { isEmail, normalizeEmail } from '../shared/email';
import { localPeople } from '../shared/meeting-form';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { useSuggestions } from './use-suggestions';
import { usePageVisible } from './use-team';

function useColleagueSuggestions(snap: Snapshot, query: string, taken: Set<string>) {
    const { t } = useI18n(snap);
    const visible = usePageVisible();
    const local = useMemo(
        () =>
            localPeople(
                snap.events.filter(
                    (event) =>
                        !snap.selectedAccountId || event.accountId === snap.selectedAccountId,
                ),
            ),
        [snap.events, snap.selectedAccountId],
    );
    return useSuggestions(
        !visible || isEmail(normalizeEmail(query)) ? '' : query,
        local,
        taken,
        t,
        snap.selectedAccountId,
    );
}

export function ColleagueEditor({
    snap,
    person,
    close,
}: {
    snap: Snapshot;
    person?: Colleague;
    close: () => void;
}) {
    const { lang, t } = useI18n(snap);
    const ru = lang === 'ru';
    const list = snap.extraPreferences?.colleagues ?? [];
    const [query, setQuery] = useState(person?.email ?? '');
    const [directoryName, setDirectoryName] = useState(false);
    const [name, setName] = useState(person?.name ?? '');
    const [room, setRoom] = useState(person?.room ?? '');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const email = normalizeEmail(query);
    const taken = new Set(list.map((p) => p.email));
    const { items } = useColleagueSuggestions(snap, query, taken);
    const emailLabel = ru ? 'Имя или почта' : 'Name or email';
    const roomLabel = ru ? 'Личная комната' : 'Personal room';
    const add = ru ? 'Добавить коллегу' : 'Add colleague';
    async function save(remove = false) {
        const url = room.trim() ? personalRoom(room) : undefined;
        if (!remove) {
            if (!isEmail(email))
                return setError(
                    ru
                        ? 'Выберите коллегу или введите почту'
                        : 'Choose a colleague or enter an email',
                );
            if (!person && taken.has(email))
                return setError(ru ? 'Уже в избранном' : 'Already in favorites');
            if (url === null)
                return setError(ru ? 'Укажите ссылку https://' : 'Enter an HTTPS link');
        }
        const updated = {
            email,
            ...(name.trim() ? { name: name.trim() } : {}),
            ...(url ? { room: url } : {}),
        };
        const colleagues = [...list];
        if (person) {
            const index = list.indexOf(person);
            if (remove) colleagues.splice(index, 1);
            else colleagues[index] = updated;
        } else colleagues.push(updated);
        setBusy(true);
        try {
            await api.saveExtraPreferences(snap.participantGroups.account, { colleagues });
            close();
        } catch (cause) {
            setError(ipcMessage(cause));
            setBusy(false);
        }
    }
    const nameLabel = ru ? 'Отображаемое имя' : 'Display name';
    return (
        <form
            className='colleague-form'
            onSubmit={(e) => {
                e.preventDefault();
                void save();
            }}
        >
            <input
                className='field'
                disabled={busy || !!person}
                aria-label={emailLabel}
                placeholder={emailLabel}
                maxLength={254}
                value={query}
                onChange={(e) => {
                    if (directoryName && normalizeEmail(e.target.value) !== email) {
                        setName('');
                        setDirectoryName(false);
                    }
                    setQuery(e.target.value);
                    setError('');
                }}
            />
            {items.map((item) => (
                <button
                    type='button'
                    className='invite-item nowrap'
                    key={item.email}
                    disabled={busy}
                    onClick={() => {
                        setQuery(item.email);
                        setName(item.name.slice(0, 160));
                        setDirectoryName(true);
                    }}
                >
                    {item.name} · {item.email}
                </button>
            ))}
            <input
                className='field'
                disabled={busy}
                aria-label={nameLabel}
                placeholder={nameLabel}
                maxLength={160}
                value={name}
                onChange={(e) => {
                    setName(e.target.value);
                    setDirectoryName(false);
                }}
            />
            <input
                className='field'
                disabled={busy}
                aria-label={roomLabel}
                placeholder={`${roomLabel} · https://…`}
                maxLength={2048}
                value={room}
                onChange={(e) => setRoom(e.target.value)}
            />
            {error && (
                <span role='alert' className='msg bad'>
                    {error}
                </span>
            )}
            <div className='schedule-line'>
                <button type='submit' disabled={busy} className='btn primary compact'>
                    {person ? t.save : add}
                </button>
                {list.length > 0 && (
                    <button type='button' disabled={busy} className='btn compact' onClick={close}>
                        {t.cancel}
                    </button>
                )}
                {person && (
                    <button
                        type='button'
                        disabled={busy}
                        className='btn compact'
                        onClick={() => {
                            void save(true);
                        }}
                    >
                        {ru ? 'Убрать из избранного' : 'Remove from favorites'}
                    </button>
                )}
            </div>
        </form>
    );
}
