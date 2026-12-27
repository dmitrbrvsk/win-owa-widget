import { type MailItemRef } from './mail-fields';

/** The server's answer for each requested message; a gap is a change nobody confirmed. */
export type ChangedRefs = Array<MailItemRef | undefined>;

export interface Moved {
    ref: MailItemRef;
    from: string;
}

/** The last move, which the window can take back once without naming any message. */
export class MailUndo {
    private record?: { token: string; items: Moved[] };

    /** Offers a token only when every message is known to have moved and where it came from. */
    remember(targets: Array<{ parent?: string }>, moved: ChangedRefs): string | undefined {
        const items = targets.flatMap(({ parent }, index) => {
            const ref = moved[index];
            return ref && parent ? [{ ref, from: parent }] : [];
        });
        if (items.length !== targets.length) return undefined;
        const token = crypto.randomUUID();
        this.record = { token, items };
        return token;
    }

    take(token: unknown): Moved[] {
        const { record } = this;
        if (!record || record.token !== token) throw new Error('Нечего отменять / Nothing to undo');
        this.record = undefined;
        return record.items;
    }

    /** A move back that never left can be asked for again with the same token. */
    restore(token: string, items: Moved[]) {
        this.record ??= { token, items };
    }

    clear() {
        this.record = undefined;
    }
}
