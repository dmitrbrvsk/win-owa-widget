import { DIAGNOSTIC_STAGES, diagnosticCode, initialDiagnostics } from '../shared/diagnostics';
import { participantGroupAccount } from '../shared/participant-groups';
import {
    type AppSettings,
    type ConnectionDiagnostics,
    type ConnectionTestResult,
    type DiagnosticStage,
    type SettingsUpdate,
} from '../shared/types';
import { sanitizeUpdate } from '../shared/validate';

import { OwaClient } from './owa/client';
import { OwaError } from './owa/http';
import { describeSyncError } from './calendar-connection';
import { type CalendarRuntime } from './calendar-runtime';
import { RequestGate } from './limits';
import { describeError, log } from './log';

export class CalendarDiagnostics {
    private readonly testGate = new RequestGate(1, 6, 60_000);
    constructor(private readonly runtime: CalendarRuntime) {}
    async testConnection(
        update: SettingsUpdate,
        progress?: (d: ConnectionDiagnostics) => void,
        confirmRetry?: () => Promise<boolean>,
    ): Promise<ConnectionTestResult> {
        if (this.runtime.profile?.validateConnection) {
            const draft = this.runtime.editedAccount(
                sanitizeUpdate(update, this.runtime.settings).settings.account,
            );
            if (
                participantGroupAccount(draft) !==
                participantGroupAccount(this.runtime.settings.account)
            )
                throw new Error('Сохраните параметры аккаунта перед проверкой подключения');
        }
        const release = this.testGate.enter();
        const { generation } = this.runtime;
        try {
            const retryApproved = await this.runtime.authorizeAuthenticationRetry(confirmRetry);
            this.runtime.assertGeneration(generation);
            return await this.doTestConnection(update, progress, retryApproved);
        } finally {
            release();
        }
    }
    private async doTestConnection(
        update: SettingsUpdate,
        progress?: (d: ConnectionDiagnostics) => void,
        retryApproved = false,
    ): Promise<ConnectionTestResult> {
        const { generation } = this.runtime;
        const diagnostics = initialDiagnostics();
        const emit = () => {
            if (generation !== this.runtime.generation) return;
            this.runtime.lastDiagnostics = structuredClone(diagnostics);
            progress?.(structuredClone(diagnostics));
        };
        const passed = (stage: DiagnosticStage) => {
            if (diagnostics.stages[stage] === 'passed') return;
            diagnostics.stages[stage] = 'passed';
            const next = DIAGNOSTIC_STAGES[DIAGNOSTIC_STAGES.indexOf(stage) + 1];
            if (next && diagnostics.stages[next] === 'pending')
                diagnostics.stages[next] = 'running';
            emit();
        };
        emit();
        if (this.runtime.demo) {
            for (const stage of DIAGNOSTIC_STAGES) diagnostics.stages[stage] = 'skipped';
            emit();
            return { ok: true, message: 'Демо-режим: подключение не проверялось', diagnostics };
        }
        const clean = sanitizeUpdate(update, this.runtime.settings);
        const a = this.runtime.profile ? this.runtime.settings.account : clean.settings.account;
        let client: OwaClient | undefined;
        try {
            client = this.createProbe(a, clean.password, passed, retryApproved);
            this.runtime.probe = client;
            log.info(`test: connecting to ${client.host}`);
            const now = new Date();
            const events = await client.fetchCalendarView(
                new Date(now.getFullYear(), now.getMonth(), now.getDate()),
                new Date(now.getTime() + 7 * 86_400_000),
            );
            this.runtime.assertGeneration(generation);
            this.runtime.untrusted = undefined;
            passed('calendar');
            log.info(`test: ok, ${events.length} events`);
            // A successful probe using saved credentials can resume sync. Unsaved credentials cannot:
            // the active client would otherwise retry the old password without another native decision.
            if (
                retryApproved &&
                clean.password === undefined &&
                participantGroupAccount(a) ===
                    participantGroupAccount(this.runtime.settings.account)
            ) {
                this.runtime.authLatched = false;
                this.runtime.rebuildClient();
                void this.runtime.syncNow('manual');
            }
            return {
                ok: true,
                message: `Подключено. Встреч на неделю: ${events.length}`,
                eventCount: events.length,
                diagnostics,
            };
        } catch (e) {
            if (generation !== this.runtime.generation)
                return { ok: false, message: 'Аккаунт изменился: повторите проверку' };
            return this.failed(e, diagnostics, emit);
        } finally {
            client?.dispose();
            if (this.runtime.probe === client) this.runtime.probe = undefined;
        }
    }

    private createProbe(
        a: AppSettings['account'],
        entered: string | undefined,
        passed: (stage: DiagnosticStage) => void,
        retryApproved: boolean,
    ) {
        if (this.runtime.authLatched && !retryApproved)
            throw new OwaError(
                'auth',
                'Вход заблокирован после ошибки: подтвердите повторную попытку в настройках',
            );
        const password = entered === undefined ? this.runtime.passwordFor(a) : entered || undefined;
        const useWindowsAuth = this.runtime.profile ? a.useWindowsAuth : !a.username || !password;
        if (!useWindowsAuth && !password) throw new Error('Введите пароль для ручного входа');
        return new OwaClient({
            serverUrl: a.serverUrl,
            ...this.runtime.sessions.options(this.runtime.settings.account, a.serverUrl, 'test'),
            onConnectionStage: passed,
            useWindowsAuth,
            username: useWindowsAuth ? undefined : a.username,
            password: useWindowsAuth ? undefined : password,
        });
    }
    private failed(
        e: unknown,
        diagnostics: ConnectionDiagnostics,
        emit: () => void,
    ): ConnectionTestResult {
        this.runtime.untrusted = e instanceof OwaError ? e.cert : undefined;
        if (e instanceof OwaError && e.kind === 'auth') {
            this.runtime.authLatched = true;
            this.runtime.setSync({
                phase: 'error',
                lastSuccess: this.runtime.sync.lastSuccess,
                ...describeSyncError(e),
            });
        }
        log.warn(`test: failed: ${describeError(e)}`);
        const d = describeSyncError(e);
        diagnostics.errorKind = d.errorKind;
        if (e instanceof OwaError) {
            diagnostics.httpStatus = e.status;
            diagnostics.errorCode = diagnosticCode(e.detail);
            if (e.status || e.kind === 'certificate') diagnostics.stages.server = 'passed';
            if (e.status) diagnostics.stages.certificate = 'passed';
        }
        let failed: DiagnosticStage = 'server';
        if (d.errorKind === 'certificate') failed = 'certificate';
        else if (diagnostics.stages.auth === 'passed') failed = 'calendar';
        else if (diagnostics.stages.certificate === 'passed') failed = 'auth';
        diagnostics.stages[failed] = 'failed';
        for (const stage of DIAGNOSTIC_STAGES)
            if (diagnostics.stages[stage] === 'running' || diagnostics.stages[stage] === 'pending')
                diagnostics.stages[stage] = 'skipped';
        emit();
        return {
            ok: false,
            message: d.error ?? 'Ошибка',
            untrustedCert: d.untrustedCert,
            diagnostics,
        };
    }
}
