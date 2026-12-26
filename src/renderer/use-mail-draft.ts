import { useContext, useLayoutEffect, useState } from 'react';

import { dateText } from '../shared/meeting-form';
import { type Delivery } from '../shared/outbox';
import { type Snapshot } from '../shared/types';

import { type Draft, type Kept } from './outbox-queue';
import {
    confirmDiscard,
    DraftContext,
    type DraftOwner,
    draftOwner,
    sameOwner,
} from './window-drafts';

export function useSender(snap: Snapshot) {
    const drafts = useContext(DraftContext);
    const [sender, setSender] = useState<DraftOwner | undefined>(() => drafts?.mail?.owner);
    const select = (id: string) => setSender(draftOwner(snap, id));
    const current = sender && sameOwner(snap, sender);
    useLayoutEffect(() => {
        if (!current) drafts?.saveMail();
    }, [current, drafts]);
    return { select, sender: current ? sender : undefined, close: () => setSender(undefined) };
}

function tomorrow() {
    const day = new Date();
    day.setDate(day.getDate() + 1);
    return `${dateText(day)}T09:00`;
}

export const empty: Draft = { to: '', cc: '', subject: '', body: '' };
export const filled = (draft: Draft) => Object.values(draft).some(Boolean);

export function useMailDraft(snap: Snapshot, account: string) {
    const drafts = useContext(DraftContext);
    const [draft, setDraft] = useState(() => drafts?.mail?.draft ?? empty);
    const [kept, setKept] = useState<Kept[]>(() => drafts?.mail?.kept ?? []);
    const [scheduled, setScheduled] = useState(() => drafts?.mail?.scheduled ?? false);
    const [when, setWhen] = useState(() => drafts?.mail?.when ?? tomorrow());
    const [undo, setUndo] = useState<Delivery['undo']>(() => drafts?.mail?.undo ?? 20);
    useLayoutEffect(() => {
        drafts?.saveMail(
            filled(draft) || kept.length
                ? { owner: draftOwner(snap, account), draft, kept, scheduled, when, undo }
                : undefined,
        );
    }, [drafts, snap, account, draft, kept, scheduled, when, undo]);

    function canDiscard(ru: boolean) {
        return (
            (!filled(draft) && !kept.length) ||
            confirmDiscard(
                ru
                    ? 'Закрыть исходящие и удалить несохраненные черновики? Письма в очереди останутся.'
                    : 'Close the outbox and discard unsaved drafts? Queued messages will remain.',
            )
        );
    }
    return {
        draft,
        setDraft,
        kept,
        setKept,
        scheduled,
        setScheduled,
        when,
        setWhen,
        undo,
        setUndo,
        canDiscard,
    };
}
