import { runtime } from '../src/main/app-runtime';
import { snapshotUpdate } from '../src/main/app-snapshot';
import { initializeCalendarRuntime } from '../src/main/calendar-context';
import { CalendarService } from '../src/main/calendar-service';
import { OwaClient } from '../src/main/owa/client';
import { OwaError } from '../src/main/owa/errors';
import { ensurePopup } from '../src/main/popup-window';
import { registerIpc } from '../src/main/register-ipc';
import { openWelcome } from '../src/main/widget-windows';
import { type CertInfo } from '../src/shared/types';

import '../src/main';

export function auditFirstRun() {
    openWelcome(true);
}
export function auditSnapshotUpdate() {
    return snapshotUpdate();
}
export function auditBoot(demo: boolean, profiles: boolean) {
    if (profiles) initializeCalendarRuntime();
    else runtime.service = new CalendarService(demo);
    registerIpc();
    return runtime.service;
}
export function auditAccounts() {
    ensurePopup();
    return runtime.accounts;
}
export function auditCertificate(cert: CertInfo) {
    OwaClient.prototype.fetchCalendarView = async () => {
        const error = new OwaError('certificate', 'Synthetic certificate failure');
        error.cert = cert;
        throw error;
    };
}
