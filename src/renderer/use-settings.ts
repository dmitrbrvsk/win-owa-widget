import { useState } from 'react';

import { checkServerUrl, serverKey } from '../shared/server-url';
import { type AppSettings, type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { useUnsavedInput } from './unsaved-input';

export function useSettings(snap: Snapshot) {
    const { t, lang } = useI18n(snap);
    const [s, setS] = useState<AppSettings>(snap.settings);
    /** The form as last saved: anything else in it would be lost with the window. */
    const [stored, setStored] = useState(s);
    const [password, setPassword] = useState('');
    const [clearPassword, setClearPassword] = useState(false);
    const [saved, setSaved] = useState(false);
    const [serverSaved, setServerSaved] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [passwordDropped, setPasswordDropped] = useState(false);
    const [cacheMsg, setCacheMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const [notesMsg, setNotesMsg] = useState<{ ok: boolean; text: string } | null>(null);

    const diagnosticsOwner = snap.participantGroups.account;
    const acc = s.account;
    // The pin lives in the main process; show the live value, not the form's copy.
    const pinned = snap.settings.account;
    const setAcc = (patch: Partial<AppSettings['account']>) =>
        setS({ ...s, account: { ...acc, ...patch } });
    const update = () => ({ settings: s, password: clearPassword ? '' : password || undefined });
    const server = checkServerUrl(acc.serverUrl);
    const serverChanged = serverKey(acc.serverUrl) !== serverKey(pinned.serverUrl);
    const editingConnection =
        !!snap.accounts &&
        (serverChanged ||
            acc.username.trim().toLowerCase() !== pinned.username.trim().toLowerCase());
    const storedPassword =
        (snap.accounts ? pinned.hasPassword : acc.hasPassword) &&
        !editingConnection &&
        !clearPassword;

    useUnsavedInput(clearPassword || !!password || JSON.stringify(s) !== JSON.stringify(stored));

    async function deleteNotes() {
        setNotesMsg(null);
        try {
            const n = await api.clearNotes();
            setNotesMsg({ ok: true, text: n > 0 ? t.notesDeleted(n) : t.notesNone });
            setTimeout(() => setNotesMsg(null), 4000);
        } catch (e) {
            setNotesMsg({ ok: false, text: ipcMessage(e) });
        }
    }

    async function resetCache() {
        setCacheMsg(null);
        try {
            await api.clearCache();
            setCacheMsg({ ok: true, text: t.cacheCleared });
            setTimeout(() => setCacheMsg(null), 4000);
        } catch (e) {
            setCacheMsg({ ok: false, text: ipcMessage(e) });
        }
    }

    async function save(what: 'all' | 'server' = 'all') {
        setSaveError(null);
        setPasswordDropped(false);
        try {
            const result = await api.saveSettings(update(), snap.selectedAccountId);
            setPasswordDropped(result.passwordRemoved);
        } catch (e) {
            setSaveError(ipcMessage(e));
            return;
        }
        setStored(s);
        setPassword('');
        setClearPassword(false);
        if (what === 'server') {
            setServerSaved(true);
            setTimeout(() => setServerSaved(false), 3000);
        } else {
            setSaved(true);
            setTimeout(() => setSaved(false), 2000);
        }
    }

    return {
        t,
        s,
        setS,
        lang,
        save,
        saved,
        connectionSettings: {
            snap,
            t,
            acc,
            server,
            setAcc,
            save,
            serverSaved,
            saveError,
            passwordDropped,
            serverChanged,
            lang,
            setPassword,
            storedPassword,
            password,
            setClearPassword,
            pinned,
            setSaveError,
            diagnosticsOwner,
            editingConnection,
            update,
        },
        preferences: { t, lang, setSaveError, s, setS },
        supportSettings: { t, diagnosticsOwner, snap, notesMsg, deleteNotes, cacheMsg, resetCache },
    };
}
