import { createContext } from 'react';

import { type Delivery } from '../shared/outbox';
import { type Snapshot } from '../shared/types';

import { type Form } from './create-form-state';
import { type Draft, type Kept } from './outbox-queue';

export type DraftOwner = { id: string; revision?: number };

export function draftOwner(snap: Snapshot, id = snap.selectedAccountId): DraftOwner {
    return snap.demo
        ? { id: 'demo' }
        : { id: id ?? '', revision: snap.accounts?.find((a) => a.id === id)?.ownerRevision };
}

export function sameOwner(snap: Snapshot, owner: DraftOwner) {
    return snap.demo
        ? owner.id === 'demo'
        : snap.accounts?.some((a) => a.id === owner.id && a.ownerRevision === owner.revision);
}

interface MailDraft {
    owner: DraftOwner;
    draft: Draft;
    kept: Kept[];
    scheduled: boolean;
    when: string;
    undo: Delivery['undo'];
}

// One renderer window only. Privacy unmounts the editors and removes their DOM.
// Do not persist these values or restore them across a change of mailbox owner.
export class WindowDrafts {
    meeting?: { owner: DraftOwner; form: Form };
    mail?: MailDraft;

    saveMeeting(snap: Snapshot, form?: Form) {
        this.meeting = form ? { owner: draftOwner(snap), form } : undefined;
    }

    saveMail(value?: MailDraft) {
        this.mail = value;
    }
}

export const DraftContext = createContext<WindowDrafts | null>(null);

export function confirmDiscard(message: string) {
    // eslint-disable-next-line no-alert -- Resolve the choice before replacing a draft or closing its dialog.
    return window.confirm(message);
}
