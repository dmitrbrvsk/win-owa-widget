import { useState } from 'react';

import { DEFAULT_PREFERENCES, type ExtraPreferences } from '../shared/meeting-extras';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { useUnsavedInput } from './unsaved-input';

/** Edits of the per-account reminder options, saved together with the rest of the settings. */
export function useExtraPreferences(snap: Snapshot) {
    const { account } = snap.participantGroups;
    const [edit, setEdit] = useState<{ account: string; changes: Partial<ExtraPreferences> }>({
        account,
        changes: {},
    });
    // Edits made for one mailbox never carry over to another.
    const changes = edit.account === account ? edit.changes : {};
    const changed = !!Object.keys(changes).length;
    useUnsavedInput(changed);
    return {
        prefs: { ...(snap.extraPreferences ?? DEFAULT_PREFERENCES), ...changes },
        change: (patch: Partial<ExtraPreferences>) =>
            setEdit({ account, changes: { ...changes, ...patch } }),
        save: async () => {
            if (!changed) return;
            await api.saveExtraPreferences(account, changes);
            setEdit({ account, changes: {} });
        },
    };
}

export type ExtraPreferencesEditor = ReturnType<typeof useExtraPreferences>;
