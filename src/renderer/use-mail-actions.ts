import { useState } from 'react';

import { type MailChangeResult, type MailEdit, type MailFolderView } from '../shared/mail';

import { api } from './api';
import { ipcMessage } from './hooks';
import { retryStale } from './use-mail-thread';

const quiet = { notice: '', error: '', undo: '' };

export function useMailActions(
    account: string,
    {
        en,
        folders,
        revive,
        onChanged,
    }: {
        en: boolean;
        folders: MailFolderView[];
        /** Makes the listed messages known to the main process again. */
        revive: () => Promise<unknown>;
        /** Without a change the window cannot tell what happened and reads everything again. */
        onChanged: (change?: { ids: string[]; edit: MailEdit }) => void;
    },
) {
    const [pending, setPending] = useState(false);
    const [result, setResult] = useState(quiet);
    /** A failed request leaves `kept` on screen, so that its undo can be asked for again. */
    async function run(work: () => Promise<void>, kept = quiet) {
        if (pending) return;
        setPending(true);
        setResult(quiet);
        try {
            await work();
        } catch (e) {
            setResult({ ...kept, error: ipcMessage(e) });
        } finally {
            setPending(false);
        }
    }
    function uncertain() {
        onChanged();
        setResult({
            ...quiet,
            error: en
                ? 'Change not confirmed. Check the message before retrying.'
                : 'Изменение не подтверждено. Проверьте письмо перед повторной попыткой.',
        });
    }
    function moved(ids: string[], folder: string, done: MailChangeResult) {
        const one = en ? 'Message moved to ' : 'Письмо перемещено в ';
        const many = en ? 'Messages moved to ' : 'Письма перемещены в ';
        const name = folders.find((f) => f.id === folder)?.name ?? '';
        setResult({
            ...quiet,
            notice: (ids.length > 1 ? many : one) + name,
            undo: (done.status === 'changed' && done.undo) || '',
        });
    }
    return {
        pending,
        notice: result.notice,
        error: result.error,
        canUndo: !!result.undo,
        dismiss: () => setResult(quiet),
        change: (ids: string[], edit: MailEdit) =>
            run(async () => {
                const folder = edit.action === 'move' ? edit.folder : undefined;
                const done = await retryStale(
                    () => api.mailChange(account, ids, edit.action, folder),
                    revive,
                );
                if (done.status === 'uncertain') return uncertain();
                onChanged({ ids, edit });
                if (folder) moved(ids, folder, done);
            }),
        undo: () =>
            run(async () => {
                const done = await api.mailUndo(account, result.undo);
                if (done.status === 'uncertain') return uncertain();
                onChanged();
            }, result),
    };
}
