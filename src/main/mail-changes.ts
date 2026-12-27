import {
    canMoveTo,
    type MailChangeResult,
    type MailEdit,
    type MailFolderView,
    mailId,
} from '../shared/mail';
import { type MailItemRef } from '../shared/mail-fields';
import { type ChangedRefs, type MailUndo, type Moved } from '../shared/mail-undo';

import { type MailContext } from './mail-backend';
import { notSubmitted } from './mail-failure';
import { type LoadedMessages } from './mail-loaded';

const CHANGE_LIMIT = 50;

function mailIds(raw: unknown): string[] {
    if (!Array.isArray(raw) || !raw.length || raw.length > CHANGE_LIMIT)
        throw new Error('Invalid mail id');
    const ids = raw.map(mailId);
    if (new Set(ids).size !== ids.length) throw new Error('Invalid mail id');
    return ids;
}

function parseEdit(action: unknown, folder: unknown): MailEdit {
    if (action === 'move') return { action, folder: mailId(folder) };
    if (
        folder === undefined &&
        (action === 'read' || action === 'unread' || action === 'flag' || action === 'unflag')
    )
        return { action };
    throw new Error('Недопустимое действие / Invalid mail action');
}

/** A lost response leaves every item unconfirmed; a request that was never sent throws. */
async function submit(
    ctx: MailContext,
    refs: MailItemRef[],
    edit: MailEdit,
    check: () => void,
): Promise<ChangedRefs> {
    let updated: ChangedRefs | undefined;
    try {
        updated = await ctx.backend.change(refs, edit, check);
    } catch (error) {
        if (notSubmitted(error)) throw error;
    }
    ctx.check();
    return refs.map((_, index) => updated?.[index]);
}

function status(updated: ChangedRefs) {
    return updated.every(Boolean) ? 'changed' : 'uncertain';
}

export interface ChangeRequest {
    ids: unknown;
    action: unknown;
    folder: unknown;
    /** The read mark on opening: nobody asked for it, so it only fails. */
    quiet?: boolean;
}

/** The window supplies intent only. Identify messages and destination from server results. */
export async function changeMessages(
    ctx: MailContext,
    state: {
        loaded: LoadedMessages;
        folders: ReadonlyMap<string, MailFolderView>;
        undo: MailUndo;
    },
    request: ChangeRequest,
): Promise<MailChangeResult> {
    const ids = mailIds(request.ids);
    const edit = parseEdit(request.action, request.folder);
    const targets = ids.map((id) => {
        const { target } = state.loaded.require(id);
        if (!target) throw new Error('Откройте письмо / Open the message');
        return target;
    });
    if (edit.action === 'move') {
        const destination = state.folders.get(edit.folder);
        if (!destination || targets.some(({ parent }) => !canMoveTo(destination, parent)))
            throw new Error('Выберите другую папку / Choose another folder');
    }
    const check = () => {
        ctx.check();
        if (targets.some((target, i) => state.loaded.require(ids[i]).target !== target))
            throw new Error('Обновите письмо / Refresh message');
    };
    const updated = await submit(
        ctx,
        targets.map(({ ref }) => ref),
        edit,
        check,
    );
    for (const [index, target] of targets.entries()) {
        const ref = updated[index];
        if (state.loaded.peek(ids[index])?.target !== target) continue;
        // A move replaces the Exchange id. A lost response also requires a fresh read,
        // except after a quiet mark: the message on screen can still be answered.
        if (edit.action === 'move') state.loaded.forget(ids[index]);
        else if (ref) target.ref = ref;
        else if (!request.quiet) state.loaded.forget(ids[index]);
    }
    if (status(updated) === 'uncertain') {
        if (request.quiet) throw new Error('Отметка не подтверждена / Read mark not confirmed');
        return { status: 'uncertain' };
    }
    const undo = edit.action === 'move' ? state.undo.remember(targets, updated) : undefined;
    return { status: 'changed', ...(undo && { undo }) };
}

/** Puts the moved messages back, one request per folder they came from. */
export async function undoMove(
    ctx: MailContext,
    undo: MailUndo,
    token: unknown,
): Promise<MailChangeResult> {
    const groups = new Map<string, Moved[]>();
    for (const item of undo.take(token))
        groups.set(item.from, [...(groups.get(item.from) ?? []), item]);
    const updated: ChangedRefs = [];
    const pending = [...groups];
    for (const [index, [folder, items]] of pending.entries()) {
        const refs = items.map(({ ref }) => ref);
        try {
            // eslint-disable-next-line no-await-in-loop -- One folder at a time through the account's session.
            updated.push(...(await submit(ctx, refs, { action: 'move', folder }, ctx.check)));
        } catch (error) {
            const rest = pending.slice(index).flatMap(([, left]) => left);
            if (notSubmitted(error)) undo.restore(token as string, rest);
            throw error;
        }
    }
    return { status: status(updated) };
}
