import { useEffect, useState } from 'react';

import { colleagueSlot, type DirectoryCard } from '../shared/colleague-card';
import { type Colleague } from '../shared/colleagues';
import { hm, shortDay } from '../shared/format';
import { mailAvailable } from '../shared/mail-target';
import { type AvailabilityResult, type Snapshot } from '../shared/types';

import { api } from './api';
import { ColleagueHistory } from './colleague-history';
import { Letter } from './colleague-letter';
import { ipcMessage, useI18n } from './hooks';
import { ScheduleDialog } from './schedule-dialog';
import { confirmDiscard } from './window-drafts';

interface Props {
    snap: Snapshot;
    p: Colleague;
    now: Date;
    status?: string;
    availability?: { value: AvailabilityResult; updated: Date };
    close: () => void;
}

export function ColleagueCard({ snap, p, now, status, availability, close }: Props) {
    const { lang } = useI18n(snap);
    const ru = lang === 'ru';
    const owner = snap.participantGroups.account;
    const [error, setError] = useState('');
    const [writing, setWriting] = useState(false);
    const [mailDirty, setMailDirty] = useState(false);
    const [dirty, setDirty] = useState(false);
    const slot =
        availability && +now - +availability.updated < 180_000
            ? colleagueSlot(snap, p.email, availability.value, now)
            : undefined;
    const finish = () => {
        if (
            (!dirty && !mailDirty) ||
            confirmDiscard(ru ? 'Закрыть без сохранения изменений?' : 'Discard unsaved changes?')
        )
            close();
    };
    const draft = () => {
        const time = slot
            ? { start: new Date(slot).toISOString(), end: new Date(slot + 1_800_000).toISOString() }
            : {};
        void api
            .openCreateMeeting({ ...time, attendees: [p.email] })
            .catch((e) => setError(ipcMessage(e)));
    };
    const mail = mailAvailable(snap.settings);
    // With mail on, the letter is written in the mail window; otherwise it goes to the outbox here.
    const write = () => {
        if (!mail) {
            setWriting(!writing);
            return;
        }
        void api
            .openMail({
                accountId: snap.primaryAccountId,
                compose: { to: [p.email], cc: [], subject: '' },
            })
            .catch((e) => setError(ipcMessage(e)));
    };
    return (
        <ScheduleDialog title={p.name || p.email} close={finish}>
            <div className='workday-form'>
                <div className='hint'>
                    {p.email} · {status}
                </div>
                <Directory owner={owner} email={p.email} ru={ru} />
                <div>
                    {slot
                        ? `${ru ? 'Общие 30 минут' : 'Shared 30 minutes'} · ${shortDay(
                              new Date(slot),
                              lang,
                          )} · ${hm(new Date(slot), lang)}`
                        : ru
                          ? 'Нет подтверждённого общего окна'
                          : 'No verified time together'}
                </div>
                <div className='schedule-line'>
                    <button className='btn primary compact' type='button' onClick={draft}>
                        {ru ? 'Назначить встречу' : 'Schedule meeting'}
                    </button>
                    <button className='btn compact' type='button' onClick={write}>
                        {ru ? 'Написать' : 'Write'}
                    </button>
                    {p.room && (
                        <button
                            className='btn compact'
                            type='button'
                            onClick={() => {
                                void api
                                    .openColleagueRoom(owner, p.email, p.room!)
                                    .catch((e) => setError(ipcMessage(e)));
                            }}
                        >
                            {ru ? 'Позвонить' : 'Call'} · {new URL(p.room).host}
                        </button>
                    )}
                </div>
                {error && <div role='alert'>{error}</div>}
                {!mail && (
                    <div hidden={!writing}>
                        <Letter
                            setDirty={setMailDirty}
                            ru={ru}
                            email={p.email}
                            account={snap.primaryAccountId ?? 'demo'}
                        />
                    </div>
                )}
                <PersonalNote {...{ owner, email: p.email, ru, setDirty }} />
                <ColleagueHistory {...{ snap, now, ru, email: p.email }} />
            </div>
        </ScheduleDialog>
    );
}
interface Person {
    owner: string;
    email: string;
    ru: boolean;
}
function Directory({ owner, email, ru }: Person) {
    const [profile, setProfile] = useState<DirectoryCard | null>();
    useEffect(() => {
        let live = true;
        void api
            .colleagueProfile(owner, email)
            .then((value) => {
                if (live) setProfile(value);
            })
            .catch(() => {
                if (live) setProfile(null);
            });
        return () => {
            live = false;
        };
    }, [owner, email]);
    if (profile === undefined) return <div>…</div>;
    const unavailable = ru ? 'Часть данных справочника недоступна' : 'Directory details incomplete';
    if (!profile) return <div className='hint'>{unavailable}</div>;
    return (
        <div>
            <strong>
                {[profile.name, profile.title, profile.department, profile.office]
                    .filter(Boolean)
                    .join(' · ')}
            </strong>
            {profile.manager && (
                <div>
                    {ru ? 'Руководитель' : 'Manager'} · {profile.manager}
                </div>
            )}
            {profile.partial && <div className='hint'>{unavailable}</div>}
            <details>
                <summary>{ru ? 'Оргструктура' : 'Organization'}</summary>
                {profile.chain.length > 0 && <div>{profile.chain.join(' → ')}</div>}
                <div>
                    {ru ? 'Коллеги' : 'Peers'} · {profile.peers.join(', ') || '—'}
                </div>
                <div>
                    {ru ? 'Подчинённые' : 'Direct reports'} · {profile.reports.join(', ') || '—'}
                </div>
            </details>
        </div>
    );
}

function PersonalNote({
    owner,
    email,
    ru,
    setDirty,
}: Person & { setDirty: (value: boolean) => void }) {
    const [base, setBase] = useState<string>();
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
        let live = true;
        void api
            .colleagueNote(owner, email)
            .then((text) => {
                if (live) {
                    setNote(text);
                    setBase(text);
                }
            })
            .catch((e) => {
                if (live) setError(ipcMessage(e));
            });
        return () => {
            live = false;
        };
    }, [owner, email]);
    async function save() {
        if (base === undefined) return;
        setBusy(true);
        setError('');
        try {
            setBase(await api.colleagueNote(owner, email, { base, note }));
            setDirty(false);
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <div className='schedule-block'>
            <label>
                {ru
                    ? 'Моя заметка · только на этом компьютере'
                    : 'Personal note · this device only'}
                <textarea
                    className='field'
                    rows={3}
                    disabled={busy || base === undefined}
                    value={note}
                    maxLength={2000}
                    onChange={(e) => {
                        setNote(e.target.value);
                        setDirty(e.target.value !== base);
                    }}
                />
            </label>
            {error && <span role='alert'>{error}</span>}
            <button
                className='btn compact'
                type='button'
                disabled={busy || base === undefined || base === note}
                onClick={() => {
                    void save();
                }}
            >
                {ru ? 'Сохранить заметку' : 'Save note'}
            </button>
        </div>
    );
}
