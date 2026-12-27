import { type MailCheck, type MailSummary, type MailUnreadItem } from '../shared/mail';

import { describeError, log } from './log';
import { type MailService } from './mail-service';

export interface WatchedAccount {
    id?: string;
    /** Set only when there are several accounts to tell apart. */
    label?: string;
    visible: boolean;
    mail: Pick<MailService, 'check'>;
}

interface Dependencies {
    accounts(): WatchedAccount[];
    enabled(): boolean;
    arrived(account: WatchedAccount, fresh: MailSummary[]): void;
    changed(accountId?: string): void;
}

interface Seen extends MailCheck {
    /** Delivery time of the latest letter ever seen: only later ones are new. */
    watermark: number;
}

const LISTED = 5;
const delivered = (letter: MailSummary) => Date.parse(letter.received) || 0;
const signature = ({ unread, items }: MailCheck) =>
    JSON.stringify([unread, items.map((item) => [item.id, item.received])]);

/** Unread mail of every account, kept in memory only. */
export class MailWatch {
    private readonly seen = new Map<string, Seen>();
    /** Accounts being checked; true once another check was asked for meanwhile. */
    private readonly running = new Map<string, boolean>();

    constructor(private readonly deps: Dependencies) {}

    async check(accountId?: string): Promise<void> {
        const key = accountId ?? '';
        if (this.running.has(key)) {
            // The running check may have read the mailbox before what this one is asked for.
            this.running.set(key, true);
            return;
        }
        let answered: boolean;
        do {
            this.running.set(key, false);
            // eslint-disable-next-line no-await-in-loop -- The repeat must follow the first read.
            answered = await this.read(accountId);
            // A failing mailbox is left for the next sync.
        } while (answered && this.running.get(key));
        this.running.delete(key);
    }

    private async read(accountId?: string): Promise<boolean> {
        const account = this.find(accountId);
        if (!account || !this.deps.enabled()) return false;
        try {
            const answer = await account.mail.check();
            if (this.deps.enabled() && this.find(accountId)) this.apply(account, answer);
            return true;
        } catch (e) {
            // A missing or failing mailbox must not disturb the calendar.
            log.warn(`mail: check failed: ${describeError(e)}`);
            return false;
        }
    }

    checkAll() {
        for (const account of this.deps.accounts()) void this.check(account.id);
    }

    forget(accountId: string) {
        if (this.seen.delete(accountId)) this.deps.changed(accountId || undefined);
    }

    clear() {
        if (!this.seen.size) return;
        this.seen.clear();
        this.deps.changed();
    }

    unread(): number {
        return this.shown().reduce((sum, { state }) => sum + state.unread, 0);
    }

    items(): MailUnreadItem[] {
        return this.shown()
            .flatMap(({ account: { id, label }, state }) =>
                state.items.map((item) => ({ ...item, accountId: id, accountLabel: label })),
            )
            .toSorted((a, b) => delivered(b) - delivered(a))
            .slice(0, LISTED);
    }

    /** Whether the last check of the account found this conversation. */
    has(accountId: string | undefined, conversation: string): boolean {
        const state = this.seen.get(accountId ?? '');
        return !!state?.items.some((item) => item.id === conversation);
    }

    /** What is known about the accounts the calendar shows now. */
    private shown() {
        return this.deps.accounts().flatMap((account) => {
            const state = account.visible && this.seen.get(account.id ?? '');
            return state ? [{ account, state }] : [];
        });
    }

    private find(accountId?: string) {
        return this.deps.accounts().find((account) => account.id === accountId);
    }

    private apply(account: WatchedAccount, answer: MailCheck) {
        const key = account.id ?? '';
        const before = this.seen.get(key);
        const times = answer.items.map(delivered);
        const watermark = Math.max(before?.watermark ?? (times.length ? 0 : Date.now()), ...times);
        this.seen.set(key, { ...answer, watermark });
        if (!before || signature(before) !== signature(answer)) this.deps.changed(account.id);
        const fresh = before
            ? answer.items.filter((item) => delivered(item) > before.watermark)
            : [];
        if (fresh.length) this.deps.arrived(account, fresh);
    }
}
