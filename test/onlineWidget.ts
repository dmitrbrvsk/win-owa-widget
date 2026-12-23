import { vi } from 'vitest';

import { demoAvailability, demoEvents } from '../src/main/demo';
import { type AppSettings } from '../src/shared/types';

import { bootWidget } from './widgetRuntime';

interface Actions {
    onClick?: () => void;
    onAction?: (id: string, minutes?: number) => void;
    onFailed?: () => void;
    onShown?: () => void;
}

export async function online(locale = 'en') {
    const sendMail = vi.fn();
    const client = {
        mail: (check?: () => void) => ({
            send: async (letter: unknown) => {
                check?.();
                await sendMail(letter);
            },
        }),
        fetchCalendarView: vi.fn(async () => demoEvents().slice(2, 3)),
        dispose: vi.fn(),
        respond: vi.fn(),
        deleteCancelled: vi.fn(),
        fetchDetails: vi
            .fn()
            .mockResolvedValue({ attendees: [], bodyText: 'https://example.org/info' }),
        getAvailability: vi.fn(async (emails: string[], start: Date, end: Date) =>
            demoAvailability({
                emails,
                start: start.toISOString(),
                end: end.toISOString(),
            }),
        ),
    };
    const notifications = {
        toastsSupported: () => true,
        showToast: vi.fn<
            (
                content: { title: string; body: string },
                actions: Actions,
                options?: object,
            ) => boolean
        >(() => true),
        closeAllToasts: vi.fn(),
        closeReminderToast: vi.fn(),
        closeAccountToasts: vi.fn(),
        dismissToastGroup: vi.fn(),
        hasReminderToast: () => true,
    };
    const h = await bootWidget(false, locale, { client, notifications });
    await h.call('welcome', 'finishWelcome', false);
    h.prompt.mockResolvedValue({ response: 1 });
    const account = (await h.call('settings', 'addAccount', {
        serverUrl: 'work.example.org',
        label: 'Work',
        username: '',
    })) as string;
    await h.call('settings', 'setPrimaryAccount', account);
    await h.call('settings', 'syncNow');
    const save = async (patch: Partial<AppSettings>) => {
        const result = await h.call(
            'settings',
            'saveSettings',
            { settings: { ...(await h.snap('settings')).settings, ...patch } },
            account,
        );
        await vi.advanceTimersByTimeAsync(0);
        return result;
    };
    const sync = async (events: ReturnType<typeof demoEvents>) => {
        client.fetchCalendarView.mockResolvedValue(events);
        await h.call('settings', 'syncNow');
        await vi.advanceTimersByTimeAsync(0);
    };
    return { ...h, client, sendMail, notifications, account, save, sync, events: demoEvents() };
}
