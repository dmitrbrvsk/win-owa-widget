import { OwaError } from './owa/errors';

/**
 * Like RequestGate, but a request over the concurrency cap waits for its turn (first come, first
 * served). For callers that legitimately run in parallel, such as an MCP client reading mail.
 */
export class RequestQueue {
    private starts: number[] = [];
    private running = 0;
    private readonly waiting: Array<() => void> = [];

    constructor(
        private readonly maxConcurrent: number,
        private readonly maxPerWindow: number,
        private readonly windowMs: number,
    ) {}

    /** `confirmed`: the person has just approved this change, so the window budget cannot refuse it. */
    async enter(confirmed = false): Promise<() => void> {
        const now = Date.now();
        this.starts = this.starts.filter((t) => now - t < this.windowMs);
        if (!confirmed && this.starts.length >= this.maxPerWindow)
            throw new OwaError(
                'other',
                'Слишком много запросов к серверу',
                undefined,
                undefined,
                this.starts[0] + this.windowMs,
            );
        this.starts.push(now);
        if (this.running < this.maxConcurrent) this.running += 1;
        else
            await new Promise<void>((resolve) => {
                this.waiting.push(resolve);
            });
        let done = false;
        return () => {
            if (done) return;
            done = true;
            // Hand the slot over directly, so a newcomer cannot overtake the queue.
            const next = this.waiting.shift();
            if (next) next();
            else this.running -= 1;
        };
    }
}
