import { safeUrl, urlHost } from '../shared/meeting-url';

import { RequestGate } from './limits';

interface Dependencies {
    confirm: (page: Electron.MessageBoxOptions) => Promise<number>;
    open: (url: string) => Promise<void>;
    /** Throws once mail may no longer be used. */
    check: () => void;
    en: () => boolean;
}

/**
 * A link of a letter is somebody else's: the person reads the whole address in a dialog the page
 * cannot press, and only then does the browser get it.
 */
export function createLinkOpener({ confirm, open, check, en }: Dependencies) {
    const gate = new RequestGate(1);
    return async (raw: unknown) => {
        check();
        const url = typeof raw === 'string' ? safeUrl(raw) : null;
        if (!url) throw new Error('Ссылка не открывается / This link cannot be opened');
        const release = gate.enter();
        try {
            const host = urlHost(url)!;
            const answer = await confirm({
                type: 'question',
                title: en() ? 'Link from a letter' : 'Ссылка из письма',
                message: en() ? `Open a link to ${host}?` : `Открыть ссылку на ${host}?`,
                detail: url,
                buttons: en() ? ['Cancel', 'Open'] : ['Отмена', 'Открыть'],
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            });
            if (answer !== 1) return;
            check();
            await open(url);
        } finally {
            release();
        }
    };
}
