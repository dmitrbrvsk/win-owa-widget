import {
    canMoveTo,
    type MailChangeResult,
    type MailEdit,
    type MailFolderView,
    mailId,
    type MailMessage,
} from '../shared/mail';
import { type MailItemRef } from '../shared/mail-fields';
import { oneLine } from '../shared/text';

import { type MailChange } from './mail-confirm';
import { notSubmitted } from './mail-failure';
import { type MailContext } from './mail-session';

function parseEdit(action: unknown, folder: unknown): MailEdit {
    if (action === 'move') return { action, folder: mailId(folder) };
    if (
        folder === undefined &&
        (action === 'read' || action === 'unread' || action === 'flag' || action === 'unflag')
    )
        return { action };
    throw new Error('Недопустимое действие / Invalid mail action');
}

interface ChangeTarget {
    ref: MailItemRef;
    topic: string;
    parent?: string;
}

export function loadedMessage(message?: MailMessage) {
    return {
        until: Date.now() + 300_000,
        files: message?.attachments ?? [],
        canExpand: !!message?.canExpand,
        target: message && changeTarget(message),
    };
}

function changeTarget(message: MailMessage): ChangeTarget {
    const { id, changeKey, parentFolderId, from, received, subject } = message;
    return {
        ref: { id, changeKey: changeKey || undefined },
        topic: oneLine(
            [from.address || from.name, received, subject].filter(Boolean).join(' · '),
            540,
        ),
        parent: parentFolderId,
    };
}

/** The window supplies intent only. Identify the message and destination from server results. */
export async function changeMessage(
    ctx: MailContext,
    request: {
        action: unknown;
        folder: unknown;
        folders: ReadonlyMap<string, MailFolderView>;
        target: ChangeTarget;
        checkTarget: () => boolean;
        forget: () => void;
        confirm: (ctx: MailContext, change: MailChange) => Promise<boolean>;
    },
): Promise<MailChangeResult> {
    const { target, folders } = request;
    const edit = parseEdit(request.action, request.folder);
    const destination = edit.action === 'move' ? folders.get(edit.folder) : undefined;
    if (edit.action === 'move' && (!destination || !canMoveTo(destination, target.parent)))
        throw new Error('Выберите другую папку / Choose another folder');
    const check = () => {
        ctx.check();
        if (!request.checkTarget() || (destination && folders.get(destination.id) !== destination))
            throw new Error('Обновите письмо / Refresh message');
    };
    const approved = await request.confirm(ctx, {
        action: edit.action,
        count: 1,
        topics: [target.topic],
        destination: destination?.name,
    });
    if (!approved) return { status: 'cancelled' };
    check();
    let updated: MailItemRef | undefined;
    try {
        updated = await ctx.backend.change(target.ref, edit, check);
    } catch (error) {
        if (notSubmitted(error)) throw error;
    }
    check();
    // A move replaces the Exchange id. A lost response also requires a fresh read before retrying.
    if (!updated || edit.action === 'move') request.forget();
    else target.ref = updated;
    return { status: updated ? 'changed' : 'uncertain' };
}
