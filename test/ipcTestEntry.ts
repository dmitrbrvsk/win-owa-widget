import { runtime } from '../src/main/appRuntime';
import { snapshotUpdate } from '../src/main/appSnapshot';
import { initializeCalendarRuntime } from '../src/main/calendarContext';
import { CalendarService } from '../src/main/calendarService';
import { OwaClient } from '../src/main/owa/client';
import { OwaError } from '../src/main/owa/errors';
import { ensurePopup } from '../src/main/popupWindow';
import { registerIpc } from '../src/main/registerIpc';
import { openWelcome } from '../src/main/widgetWindows';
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
    registerIpc(true);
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
