import { type MailCheck, type MailSummary } from '../shared/mail';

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

const delivered = (letter: MailSummary) => Date.parse(letter.received) || 0;
const signature = ({ unread, items }: MailCheck) =>
    JSON.stringify([unread, items.map((item) => [item.id, item.received])]);

/** Unread mail of every account, kept in memory only. */
export class MailWatch {
    private readonly seen = new Map<string, Seen>();
    private readonly running = new Set<string>();

    constructor(private readonly deps: Dependencies) {}

    async check(accountId?: string): Promise<void> {
        const key = accountId ?? '';
        const account = this.find(accountId);
        if (!account || !this.deps.enabled() || this.running.has(key)) return;
        this.running.add(key);
        try {
            const answer = await account.mail.check();
            if (this.deps.enabled() && this.find(accountId)) this.apply(account, answer);
        } catch (e) {
            // A missing or failing mailbox must not disturb the calendar.
            log.warn(`mail: check failed: ${describeError(e)}`);
        } finally {
            this.running.delete(key);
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
