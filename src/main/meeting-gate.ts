// The gate every "create meeting" request passes in the main process, in this order:
//   1. one request at a time (a double click or a flooding page is refused, not queued);
//   2. validation of everything the window sent (`parseCreateMeeting`);
//   3. rate limits (meetings and recipients per hour);
//   4. a native confirmation built from the validated data, for every calendar write: the page
//      cannot click it, so a compromised window cannot send invitations by itself;
//   5. only then the server is called.
// It has no Electron imports: the dialog and the delivery are handed in, so the order above is tested.
import { type CreateMeetingInput, type CreateMeetingResult } from '../shared/types';
import { parseCreateMeeting } from '../shared/validate';

import { GateRefused } from './gate-refused';

/** At most this many meetings, and this many recipients in all, are sent per hour, whatever the window asks. */
export const MAX_MEETINGS_PER_HOUR = 10;
export const MAX_RECIPIENTS_PER_HOUR = 300;
/** A page that keeps asking cannot keep a dialog in the person's face either: this many questions per ten minutes. */
export const MAX_PROMPTS_PER_10_MIN = 12;
const HOUR_MS = 3_600_000;
const TEN_MIN_MS = 600_000;

/** Counts what happened within the last `windowMs`; `cost` lets one entry weigh more than one (recipients). */
export class SlidingWindow {
    private entries: Array<{ at: number; cost: number }> = [];
    constructor(
        private readonly limit: number,
        private readonly windowMs: number,
    ) {}

    private prune(now: number) {
        this.entries = this.entries.filter((e) => now - e.at < this.windowMs);
    }

    used(now: number): number {
        this.prune(now);
        return this.entries.reduce((a, e) => a + e.cost, 0);
    }

    /** Whether `cost` more would stay within the limit. Does not count anything. */
    allows(now: number, cost = 1): boolean {
        return this.used(now) + cost <= this.limit;
    }

    take(now: number, cost = 1) {
        this.prune(now);
        this.entries.push({ at: now, cost });
    }
}

type Confirmation = () => Promise<boolean>;

/** One thing to do once it has been validated: who would be told, how to ask, and how to do it. */
export interface Operation {
    /** How many people the server would mail. 0 still requires confirmation: a private write can introduce external links. */
    recipients: number;
    cost?: number;
    /** Each step opens one native dialog. Only the last one authorizes delivery. */
    confirm: Confirmation | readonly Confirmation[];
    deliver(): Promise<CreateMeetingResult>;
}

export interface GateDeps {
    /** Shows the native dialog for what will be sent; true only when the person pressed "Send". */
    confirm(meeting: CreateMeetingInput): Promise<boolean>;
    /** Talks to the server. Called only after validation, limits and confirmation. */
    deliver(meeting: CreateMeetingInput): Promise<void>;
    now?: () => number;
}

export class MeetingGate {
    private busy = false;
    private readonly meetings = new SlidingWindow(MAX_MEETINGS_PER_HOUR, HOUR_MS);
    private readonly recipients = new SlidingWindow(MAX_RECIPIENTS_PER_HOUR, HOUR_MS);
    private readonly prompts = new SlidingWindow(MAX_PROMPTS_PER_10_MIN, TEN_MIN_MS);

    constructor(private readonly deps?: GateDeps) {}

    private now(): number {
        return this.deps?.now ? this.deps.now() : Date.now();
    }

    private checkLimits(count: number, cost = 1) {
        const now = this.now();
        if (!this.meetings.allows(now, cost))
            throw new GateRefused(
                `Слишком много встреч за час (не больше ${MAX_MEETINGS_PER_HOUR}). Подождите немного`,
            );
        if (!this.recipients.allows(now, count))
            throw new GateRefused(
                `Слишком много приглашений за час (не больше ${MAX_RECIPIENTS_PER_HOUR} получателей). Подождите немного`,
            );
    }

    private async confirmPages(confirm: Operation['confirm']) {
        const pages = typeof confirm === 'function' ? [confirm] : confirm;
        // The lock excludes other writers. Check the entire review up front, but charge
        // only pages that actually open, at the time they open (including a declined page).
        if (!pages.length || !this.prompts.allows(this.now(), pages.length))
            throw new GateRefused('Слишком много запросов на отправку — подождите несколько минут');
        for (const ask of pages) {
            this.prompts.take(this.now());
            // eslint-disable-next-line no-await-in-loop -- Approval requires every page in order.
            if (!(await ask())) return false;
        }
        return true;
    }

    async submit(raw: unknown, deps = this.deps): Promise<CreateMeetingResult> {
        if (!deps) throw new Error('Аккаунт не настроен');
        return this.run(async () => {
            const meeting = parseCreateMeeting(raw, new Date(this.now()));
            const count = meeting.requiredAttendees.length + meeting.optionalAttendees.length;
            return {
                recipients: count,
                confirm: () => deps.confirm(meeting),
                deliver: async () => {
                    await deps.deliver(meeting);
                    return { status: 'created', invited: count };
                },
            };
        });
    }

    /**
     * Every operation that can put mail in other people's mailboxes — creating, changing, calling off —
     * goes through this one path, in this order:
     *   1. one at a time (a double click or a looping page is refused, not queued);
     *   2. `prepare` validates what the window sent and looks up whatever else is needed, inside the lock;
     *   3. rate limits;
     *   4. the native confirmation, including personal appointments;
     *   5. the limits again, because the dialog was open for a while, and only then the server call.
     */
    async run(prepare: () => Promise<Operation>): Promise<CreateMeetingResult> {
        if (this.busy)
            throw new GateRefused('Предыдущий запрос ещё выполняется — дождитесь ответа');
        this.busy = true;
        try {
            const op = await prepare();
            const count = op.recipients;
            const cost = op.cost ?? 1;
            if (!Number.isInteger(cost) || cost < 1 || cost > MAX_MEETINGS_PER_HOUR)
                throw new Error('Invalid operation count');
            this.checkLimits(count, cost);
            // Even a personal appointment can add a URL to the browser allow-list after sync.
            // No renderer-controlled calendar content becomes trusted without native consent.
            if (!(await this.confirmPages(op.confirm))) return { status: 'cancelled' };
            // Time passed while the dialog was open: the limits are checked again, and from here the send counts.
            this.checkLimits(count, cost);
            this.meetings.take(this.now(), cost);
            this.recipients.take(this.now(), count);
            return await op.deliver();
        } finally {
            this.busy = false;
        }
    }
}
