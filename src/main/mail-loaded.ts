import { MAIL_STALE, type MailEnvelope, type MailMessage } from '../shared/mail';
import { type MailItemRef } from '../shared/mail-fields';

/** What a write needs to know about a message, taken from the server's answer. */
export interface ChangeTarget {
    ref: MailItemRef;
    parent?: string;
}

function changeTarget({ id, changeKey, parentFolderId }: MailMessage): ChangeTarget {
    return { ref: { id, changeKey: changeKey || undefined }, parent: parentFolderId };
}

function envelopeOf({ subject, from, to, cc, recipientsIncomplete }: MailMessage): MailEnvelope {
    return { subject, from, to, cc, recipientsIncomplete };
}

function loadedMessage(message?: MailMessage) {
    return {
        until: Date.now() + 300_000,
        files: message?.attachments ?? [],
        canExpand: !!message?.canExpand,
        envelope: message && envelopeOf(message),
        target: message && changeTarget(message),
    };
}

/** How much of a scrolled list stays usable: as far as a page offset reaches. */
export const SEEN_LIMIT = 10_000;

/** Ids the window may use: only those recently answered by the server. */
export class LoadedMessages {
    private readonly items = new Map<string, ReturnType<typeof loadedMessage>>();

    remember(id: string, message?: MailMessage) {
        this.items.delete(id);
        this.items.set(id, loadedMessage(message));
        while (this.items.size > SEEN_LIMIT) this.items.delete(this.items.keys().next().value!);
    }

    /** A message listed again keeps what was already read of it, while that is fresh. */
    list(id: string) {
        const item = this.items.get(id);
        if (!item || item.until <= Date.now()) this.remember(id);
    }

    /** For an answer the age does not matter: the original is read from the server again. */
    known(id: string) {
        const item = this.items.get(id);
        if (!item) throw new Error(MAIL_STALE);
        return item;
    }

    require(id: string) {
        const item = this.known(id);
        if (item.until <= Date.now()) throw new Error(MAIL_STALE);
        return item;
    }

    /** Only of a letter whose content the window was shown. */
    envelope(id: string) {
        const { envelope } = this.require(id);
        if (!envelope) throw new Error(MAIL_STALE);
        return envelope;
    }

    peek(id: string) {
        return this.items.get(id);
    }

    forget(id: string) {
        this.items.delete(id);
    }

    clear() {
        this.items.clear();
    }
}
