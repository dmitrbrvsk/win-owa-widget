import {
    BrowserWindow,
    type IpcMainInvokeEvent,
    type MessageBoxOptions,
    type WebContents,
} from 'electron';

import { IPC } from '../shared/types';
import { isFingerprint } from '../shared/validate';

import { type CalendarAccounts } from './calendar-accounts';
import { type CalendarService } from './calendar-service';
import { confirmCertificateTrust } from './certificate-consent';

interface CertificateIpc {
    handle: <A extends unknown[]>(
        channel: string,
        fn: (e: IpcMainInvokeEvent, ...args: A) => unknown,
    ) => void;
    accounts?: CalendarAccounts;
    calendarContext: (
        sender: WebContents,
        source: unknown,
    ) => { calendar: CalendarService; check: () => void };
    popup: () => BrowserWindow | undefined;
    settings: () => BrowserWindow | undefined;
    askNative: (options: MessageBoxOptions, parent: BrowserWindow) => Promise<number>;
}

/** The popup follows the aggregate sync error, which may belong to a secondary account. */
function popupCertificateContext(registry: CalendarAccounts, id: unknown, fingerprint: string) {
    const check = () => {
        const { accountId, sync } = registry.syncState;
        if (
            !accountId ||
            accountId !== id ||
            sync.phase !== 'error' ||
            sync.errorKind !== 'certificate' ||
            sync.untrustedCert?.fingerprint !== fingerprint
        )
            throw new Error('Аккаунт изменился: повторите действие');
        return accountId;
    };
    return { calendar: registry.calendar(check()), check };
}

export function registerCertificateIpc({
    handle,
    accounts,
    calendarContext,
    popup,
    settings,
    askNative,
}: CertificateIpc) {
    const certificateSettings = (e: IpcMainInvokeEvent, id: unknown) => {
        if (!settings() || BrowserWindow.fromWebContents(e.sender) !== settings())
            throw new Error('Откройте настройки аккаунтов');
        if (accounts && typeof id !== 'string')
            throw new Error('Аккаунт изменился: повторите действие');
        return calendarContext(e.sender, id);
    };
    handle(IPC.trustCertificate, async (e, fp, accountId) => {
        if (!isFingerprint(fp)) throw new Error('Недопустимый отпечаток');
        const win = BrowserWindow.fromWebContents(e.sender);
        if (!win || (win !== popup() && win !== settings()))
            throw new Error('Доверить сертификат можно только в окне настроек или виджета');
        const { calendar, check } =
            win === popup() && accounts
                ? popupCertificateContext(accounts, accountId, fp)
                : certificateSettings(e, accountId);
        const approved = await confirmCertificateTrust(calendar, fp, (options) =>
            askNative(options, win),
        );
        if (!approved) return;
        if (win.isDestroyed() || (win !== popup() && win !== settings()))
            throw new Error('Окно закрыто');
        check();
        await calendar.trustCertificate(approved);
    });
    handle(IPC.forgetCertificate, (e, id) =>
        certificateSettings(e, id).calendar.forgetCertificate(),
    );
}
