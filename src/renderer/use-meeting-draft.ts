import {
    type SetStateAction,
    useContext,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';

import { type CreateMeetingPrefill, type Snapshot } from '../shared/types';

import { api } from './api';
import { emptyForm, type Form, formFromPrefill } from './create-form-state';
import { ipcMessage } from './hooks';
import { holdUnload } from './unsaved-input';
import { confirmDiscard, DraftContext, draftOwner, sameOwner } from './window-drafts';

export function useMeetingDraft(
    snap: Snapshot,
    active: boolean,
    ru: boolean,
    onReplace: () => void,
    onError: (error: string) => void,
) {
    const epoch = useRef(0);
    useEffect(
        () => () => {
            epoch.current += 1;
        },
        [snap.selectedAccountId],
    );
    const drafts = useContext(DraftContext);
    const [restored] = useState(() => {
        const saved = drafts?.meeting;
        return saved && sameOwner(snap, saved.owner) && saved.owner.id === draftOwner(snap).id
            ? saved.form
            : undefined;
    });
    const [form, updateForm] = useState<Form>(
        () => restored ?? emptyForm(new Date(), snap.settings),
    );
    const pristine = useRef(!restored);
    function setForm(update: SetStateAction<Form>) {
        pristine.current = false;
        updateForm(update);
    }
    useLayoutEffect(() => {
        const unsaved = !pristine.current && active;
        drafts?.saveMeeting(snap, unsaved ? form : undefined);
        return unsaved ? holdUnload() : undefined;
    }, [drafts, form, active, snap]);

    const apply = useEffectEvent((p: CreateMeetingPrefill, pushed: boolean) => {
        if (
            pushed &&
            !pristine.current &&
            !confirmDiscard(
                ru
                    ? 'Заменить текущую встречу? Несохраненные изменения будут потеряны.'
                    : 'Replace the current meeting? Unsaved changes will be lost.',
            )
        )
            return;
        epoch.current += 1;
        pristine.current = true;
        updateForm(formFromPrefill(p, new Date(), snap.settings));
        onReplace();
    });
    useEffect(() => {
        const opening = epoch.current;
        const isCurrent = () => pristine.current && epoch.current === opening;
        const off = api.onCreatePrefill((next) => apply(next, true));
        // Ignore an IPC reply after typing, switching accounts or receiving a newer draft.
        void api
            .getCreatePrefill()
            .then((p) => {
                if (p && isCurrent()) apply(p, false);
            })
            .catch((e: unknown) => {
                if (isCurrent()) onError(ipcMessage(e));
            });
        return off;
    }, [onError]);
    return { form, setForm, epoch };
}
