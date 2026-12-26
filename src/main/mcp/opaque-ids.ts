import { randomUUID } from 'node:crypto';

const MAX_IDS = 5000;

/**
 * Temporary opaque ids: raw Exchange ids never leave the main process. Stable within a session,
 * invalidated when the account or revision changes or a meeting disappears.
 */
export class OpaqueIds {
    private revision = -1;
    private account = '';
    private readonly ids = new Map<string, string>();
    private readonly rawIds = new Map<string, string>();

    constructor(private readonly onIssue?: (rawId: string, id: string) => void) {}

    clear(): void {
        this.ids.clear();
        this.rawIds.clear();
        this.revision = -1;
        this.account = '';
    }

    reconcile(account: string, revision: number, present: ReadonlySet<string>): void {
        if (this.revision !== revision || this.account !== account) {
            this.revision = revision;
            this.account = account;
            this.clearIds();
        }
        for (const [rawId, id] of this.ids) {
            if (!present.has(rawId)) {
                this.ids.delete(rawId);
                this.rawIds.delete(id);
            }
        }
    }

    idFor(rawId: string): string {
        const existing = this.ids.get(rawId);
        if (existing) return existing;
        if (this.ids.size >= MAX_IDS) throw new Error('Calendar result limit reached');
        const id = randomUUID();
        this.ids.set(rawId, id);
        this.rawIds.set(id, rawId);
        this.onIssue?.(rawId, id);
        return id;
    }

    rawIdOf(id: string): string | undefined {
        return this.rawIds.get(id);
    }

    private clearIds(): void {
        this.ids.clear();
        this.rawIds.clear();
    }
}
