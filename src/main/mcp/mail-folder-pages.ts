import { randomUUID } from 'node:crypto';

import { optionalInt, optionalString } from '../../shared/mcp-args';
import { McpToolError } from '../../shared/mcp-errors';
import { oneLine } from '../../shared/text';
import { type MailFolder } from '../owa/mail-types';

import { type MailHandles } from './mail-handles';
import { type MailToolDeps } from './mail-tool-types';

interface FolderRow extends MailFolder {
    handle?: string;
}

interface Snapshot {
    rows: FolderRow[];
    byId: Map<string, FolderRow>;
}

function folderPath(row: FolderRow, byId: Map<string, FolderRow>) {
    const names: string[] = [];
    let current: FolderRow | undefined = row;
    while (current) {
        const name = oneLine(current.name, 256);
        // A cycle or an unrecognizable path cannot be confirmed safely.
        if (!name || names.length >= 32) return '';
        names.push(name.replaceAll('/', '∕'));
        current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return names.toReversed().join(' / ');
}

// Keep a stable order across pages. Bound retained folder lists independently
// of the much smaller, per-session opaque handles.
export class MailFolderPages {
    private readonly systems = new Map<string | undefined, Map<string, string>>();

    private remember(account: string | undefined, folders: MailFolder[]) {
        const ids = new Map<string, string>();
        for (const f of folders) if (f.distinguishedId) ids.set(f.id, f.distinguishedId);
        this.systems.set(account, ids);
        if (this.systems.size > 4) this.systems.delete(this.systems.keys().next().value);
        return ids;
    }

    async systemFor(account: string | undefined, id: string, deps: Pick<MailToolDeps, 'folders'>) {
        const ids =
            this.systems.get(account) ?? this.remember(account, await deps.folders(account));
        return ids.get(id);
    }

    private readonly snapshots = new Map<string, Snapshot>();

    constructor(private readonly handles: MailHandles) {}

    async list(
        args: Record<string, unknown>,
        accountId: string | undefined,
        deps: Pick<MailToolDeps, 'folders'>,
    ) {
        const cursor = optionalString(args, 'cursor', 200);
        const previous =
            cursor === undefined ? undefined : this.handles.get(accountId, 'folders', cursor);
        const limit = optionalInt(args, 'limit', 1, 100) ?? previous?.limit ?? 100;
        const offset = previous?.offset ?? 0;
        const key = previous?.snapshot ?? randomUUID();
        let snapshot = this.snapshots.get(key);
        if (!snapshot) {
            if (previous) throw new McpToolError('not_found', 'Expired mail folder cursor.');
            const rows = (await deps.folders(accountId)).map((f) => ({
                ...f,
                name: f.name.slice(0, 256),
            }));
            this.remember(accountId, rows);
            snapshot = { rows, byId: new Map(rows.map((row) => [row.id, row])) };
            if (rows.length > limit) {
                this.snapshots.set(key, snapshot);
                if (this.snapshots.size > 4)
                    this.snapshots.delete(this.snapshots.keys().next().value!);
            }
        }
        const { rows, byId } = snapshot;
        // Issue handles lazily, including parents that appear on a later page.
        const reference = (row: FolderRow) => {
            const destination = { ...row, name: folderPath(row, byId) };
            row.handle = this.handles.folderHandle(accountId, destination, row.handle);
            return row.handle;
        };
        const folders = rows.slice(offset, offset + limit).map((folder) => {
            const parent = folder.parentId && byId.get(folder.parentId);
            return {
                folder_id: reference(folder),
                name: folder.name.slice(0, 120),
                ...(folder.distinguishedId ? { system: folder.distinguishedId.slice(0, 120) } : {}),
                unread: folder.unreadCount,
                total: folder.totalCount,
                ...(parent ? { parent_id: reference(parent) } : {}),
            };
        });
        const next = offset + folders.length;
        return {
            folders,
            ...(next < rows.length
                ? {
                      next_cursor: this.handles.put(accountId, 'folders', {
                          snapshot: key,
                          offset: next,
                          limit,
                      }),
                  }
                : {}),
        };
    }
}
