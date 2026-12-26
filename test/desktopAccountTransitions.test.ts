import { expect, it, vi } from 'vitest';

import { initialDiagnostics } from '../src/shared/diagnostics';
import { participantGroupAccount } from '../src/shared/participant-groups';
import { IPC } from '../src/shared/types';

import { online } from './onlineWidget';
import { bootWidget } from './widgetRuntime';

const other = { serverUrl: 'secondary.example.org', label: 'Secondary', username: '' };

it('keeps the original account when the user declines a new server', async () => {
    // Arrange
    const h = await online();
    h.prompt.mockResolvedValueOnce({ response: 0 });

    // Act
    const result = h.call('settings', 'addAccount', other);

    // Assert
    await expect(result).rejects.toThrow('Подключение отменено');
    expect((await h.snap('settings')).accounts?.map((a) => a.id)).toEqual([h.account]);
});

it('requires confirmation in Russian before removing a profile', async () => {
    // Arrange
    const h = await online('ru');
    h.prompt.mockResolvedValueOnce({ response: 0 });

    // Act
    await h.call('settings', 'removeAccount', h.account);

    // Assert
    expect(h.prompt).toHaveBeenLastCalledWith(
        h.win('settings'),
        expect.objectContaining({
            message: 'Удалить этот аккаунт из OWA Widget?',
            buttons: ['Отмена', 'Удалить'],
            detail: 'Work\nЛокальные данные и доступ MCP будут удалены.',
        }),
    );
    expect((await h.snap('settings')).accounts).toHaveLength(1);
});

it('locks edits to their account', async () => {
    // Arrange
    const h = await online();
    await h.call('settings', 'openCreateMeeting');
    const { appWindows } = await import('../src/main/app-windows');
    appWindows.pendingPrefill = { editId: 'event' };

    // Act
    const result = h.call('create', 'selectAccount', h.account);

    // Assert
    await expect(result).rejects.toThrow('Выбор аккаунта недоступен');
    expect((await h.snap('create')).selectedAccountId).toBe(h.account);
});

it('ignores a demo profile change and does not contact a rejected server', async () => {
    // Arrange
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    const test = vi.spyOn(runtime.service, 'testConnection');
    vi.spyOn(runtime.service, 'serverChangeOf').mockReturnValue('secondary.example.org');

    // Act
    const selection = await h.call('popup', 'selectAccount', 'other');
    const result = await h.call('popup', 'testConnection', {});
    const save = h.call('popup', 'saveSettings', {});

    // Assert
    expect(selection).toBeUndefined();
    expect(result).toMatchObject({
        ok: false,
        message: 'Проверка отменена: подключение к новому серверу не подтверждено',
    });
    await expect(save).rejects.toThrow('Смена сервера отменена');
    expect(test).not.toHaveBeenCalled();
});

it.each([true, false])(
    'honors native approval for sign-in retries on save and test (approved=%s)',
    async (approved) => {
        // Arrange
        const h = await online();
        const { runtime } = await import('../src/main/app-runtime');
        const service = runtime.accounts!.primary;
        vi.spyOn(service, 'serverChangeOf').mockReturnValue(null);
        const decisions: boolean[] = [];
        vi.spyOn(service, 'applySettings').mockImplementation(async (_input, confirm) => {
            decisions.push(await confirm!());
            return { passwordRemoved: false };
        });
        vi.spyOn(service, 'testConnection').mockImplementation(
            async (_input, _progress, confirm) => {
                decisions.push(await confirm!());
                return { ok: true, message: 'done' };
            },
        );
        h.prompt.mockClear().mockResolvedValue({ response: Number(approved) });

        // Act
        await h.call('settings', 'saveSettings', {}, h.account);
        await h.call('settings', 'testConnection', {}, h.account);

        // Assert
        expect(decisions).toEqual([approved, approved]);
        expect(h.prompt).toHaveBeenCalledTimes(2);
        expect(h.prompt).toHaveBeenCalledWith(
            h.win('settings'),
            expect.objectContaining({
                cancelId: 0,
                defaultId: 0,
                message: 'Retry signing in to Exchange?',
            }),
        );
    },
);

it('drops connection progress after changing account and rejects the stale result', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const service = runtime.accounts!.primary;
    const second = await h.call('settings', 'addAccount', other);
    await h.call('settings', 'selectAccount', h.account);
    vi.spyOn(service, 'testConnection').mockImplementation(async (_input, progress) => {
        await h.call('settings', 'selectAccount', second);
        progress!(initialDiagnostics());
        return { ok: true, message: 'done' };
    });
    const { send } = h.win('settings').webContents;
    send.mockClear();

    // Act
    const result = h.call('settings', 'testConnection', {}, h.account);

    // Assert
    await expect(result).rejects.toThrow('Аккаунт изменился');
    expect(send).not.toHaveBeenCalledWith(IPC.connectionProgress, expect.anything());
});

it('stops publishing progress when the settings window closes', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const win = h.win('settings');
    vi.spyOn(runtime.accounts!.primary, 'testConnection').mockImplementation(
        async (_input, progress) => {
            win.close();
            progress!(initialDiagnostics());
            return { ok: true, message: 'done' };
        },
    );

    // Act
    await h.call('settings', 'testConnection', {}, h.account);

    // Assert
    expect(win.webContents.send).not.toHaveBeenCalledWith(
        IPC.connectionProgress,
        expect.anything(),
    );
});

it.each(['accept', 'cancel', 'switch'])(
    'checks the account again after recovery approval (%s)',
    async (action) => {
        // Arrange
        const h = await online();
        const { runtime } = await import('../src/main/app-runtime');
        const service = runtime.accounts!.primary;
        const owner = participantGroupAccount(service.settings.account);
        vi.spyOn(service, 'accountRecovery', 'get').mockReturnValue('available');
        const recover = vi.spyOn(service, 'recoverAccountData').mockImplementation(() => {});
        const answer = Promise.withResolvers<{ response: number }>();
        h.prompt.mockReturnValueOnce(answer.promise);

        // Act
        const result = h.call('settings', 'recoverAccountData', owner);
        if (action === 'switch') await h.call('settings', 'selectAccount', h.account);
        answer.resolve({ response: action === 'cancel' ? 0 : 1 });

        // Assert
        if (action === 'switch') await expect(result).rejects.toThrow('Аккаунт изменился');
        else await result;
        if (action === 'accept')
            expect(recover).toHaveBeenCalledExactlyOnceWith(owner, service.accountRevision);
        else expect(recover).not.toHaveBeenCalled();
    },
);

it('serves redacted diagnostics and blocks certificate actions outside their owning window', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const service = runtime.accounts!.primary;
    service.lastDiagnostics = initialDiagnostics();
    await h.call('settings', 'openCalendar');

    // Act
    const report = await h.call('settings', 'getSupportReport');
    const pin = `sha256/${'A'.repeat(43)}=`;
    const trust = h.call('calendar', 'trustCertificate', pin, h.account);

    // Assert
    expect(report).toMatchObject({
        format: 1,
        connection: { stages: service.lastDiagnostics.stages },
    });
    expect(JSON.stringify(report)).not.toContain('work.example.org');
    await expect(trust).rejects.toThrow('Доверить сертификат');
    await expect(h.call('calendar', 'forgetCertificate', h.account)).rejects.toThrow(
        'Откройте настройки',
    );
});

it('retains the migrated identity until legacy data has been assigned', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const { MIGRATED_ACCOUNT_ID } = await import('../src/main/account-profiles');
    const { validateConnection } = await import('../src/main/account-registry');
    const profile = { ...runtime.accounts!.profile(h.account), id: MIGRATED_ACCOUNT_ID };
    const profiles = {
        version: 1 as const,
        accounts: [profile],
        deleting: [],
        legacyPending: true,
    };

    // Act
    const update = () =>
        validateConnection(profiles, profile, {
            ...profile.settings,
            serverUrl: 'https://new.example.org',
        });

    // Assert
    expect(update).toThrow('Завершите перенос данных');
    profiles.legacyPending = false;
    expect(update).not.toThrow();
});

it('blocks profile operations in a detached window and limits group writes', async () => {
    // Arrange
    const h = await online();
    const { runtime } = await import('../src/main/app-runtime');
    const remove = vi
        .spyOn(runtime.accounts!.primary, 'deleteParticipantGroup')
        .mockImplementation(() => {});
    const { appWindows } = await import('../src/main/app-windows');
    await h.call('settings', 'openCalendar');
    appWindows.calendarWin = undefined;

    // Act
    const privacy = await h.call('calendar', 'setPrivacyMode', true).catch((e: unknown) => e);
    await Promise.all(
        Array.from({ length: 30 }, () =>
            h.call('settings', 'deleteParticipantGroup', 'owner', 'id'),
        ),
    );
    const excess = h.call('settings', 'deleteParticipantGroup', 'owner', 'id');

    // Assert
    expect(String(privacy)).toContain('Режим приватности');
    expect(runtime.service.settings.privacyMode).toBe(false);
    await expect(excess).rejects.toThrow('Слишком часто');
    expect(remove).toHaveBeenCalledTimes(30);
});

it('routes demo MCP requests without a selected account', async () => {
    // Arrange
    const h = await bootWidget();
    const { runtime } = await import('../src/main/app-runtime');
    const change = vi.spyOn(runtime.mcp, 'setAccess').mockRejectedValue(new Error('No account'));

    // Act
    const state = await h.call('popup', 'getMcpState');
    const result = h.call('popup', 'setMcpAccess', {});

    // Assert
    expect(state).toBeDefined();
    await expect(result).rejects.toThrow('No account');
    expect(change).toHaveBeenCalledWith({}, undefined, expect.any(Function));
});
