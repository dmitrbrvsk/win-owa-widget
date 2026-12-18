// Handles for mail identifiers: Exchange ids never leave the main process.
import { randomUUID } from 'node:crypto';

const MAX_HANDLES = 2000;

/** Temporary opaque ids for threads and messages, valid for the lifetime of one MCP session. */
export class MailHandles {
    private readonly byRaw = new Map<string, string>();
    private readonly byId = new Map<string, string>();

    handle(raw: string): string {
        const existing = this.byRaw.get(raw);
        if (existing) {
            this.byId.set(existing, raw);
            this.byRaw.delete(raw);
            this.byRaw.set(raw, existing);
            return existing;
        }
        const id = randomUUID();
        this.byRaw.set(raw, id);
        this.byId.set(id, raw);
        if (this.byRaw.size > MAX_HANDLES) {
            const oldest = this.byRaw.keys().next().value;
            if (oldest !== undefined) {
                const oldId = this.byRaw.get(oldest);
                this.byRaw.delete(oldest);
                if (oldId) this.byId.delete(oldId);
            }
        }
        return id;
    }

    resolve(handle: string): string | undefined {
        const raw = this.byId.get(handle);
        if (!raw) return undefined;
        // Refresh recency.
        this.byRaw.delete(raw);
        this.byRaw.set(raw, handle);
        return raw;
    }

    clear(): void {
        this.byRaw.clear();
        this.byId.clear();
    }
}
