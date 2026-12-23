// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Calendar } from '../src/renderer/Calendar';
import { OutboxButton } from '../src/renderer/Outbox';

import { choose, demo, element, press, tick } from './demoScreen';
import { click, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it('queues, restores and schedules a draft for tomorrow morning', async () => {
    const { api, snap } = await demo();
    await render(h(OutboxButton, { snap, ru: false }));
    await click('Compose and view outbox');
    await typeText(element<HTMLInputElement>('form input'), 'person@example.com');
    await typeText(element<HTMLInputElement>('form input', 2), 'Review');
    await typeText(element<HTMLTextAreaElement>('textarea'), 'Notes');
    await click('Send');
    await tick(2000);
    expect(document.body.textContent).toContain('18 sec.');
    await click('Undo');
    expect(element<HTMLTextAreaElement>('textarea').value).toBe('Notes');
    expect(await api.listLetters('demo')).toEqual([]);
    await press('[type=checkbox]');
    await click('Schedule');
    expect((await api.listLetters('demo'))[0].due).toBe(new Date(2027, 0, 12, 9).getTime());
    await render(
        h(OutboxButton, {
            snap: { ...snap, settings: { ...snap.settings, privacyMode: true } },
            ru: false,
        }),
    );
    expect(document.querySelector('dialog')).toBeNull();
});

it('keeps unsent text on rejection and restores a scheduled letter for the selected mailbox', async () => {
    const { api, snap } = await demo('lang=ru');
    snap.demo = false;
    snap.primaryAccountId = 'work';
    snap.accounts = ['work', 'other'].map((id) => ({
        id,
        label: id,
        visible: true,
        color: '#123456',
        phase: 'ok',
    }));
    const queue = vi
        .spyOn(api, 'queueLetter')
        .mockResolvedValueOnce(null)
        .mockRejectedValueOnce(new Error('Offline'));
    await render(h(OutboxButton, { snap, ru: true }));
    await click('Написать письмо и открыть исходящие');
    await choose('dialog select', 'other');
    await choose('.outbox-options select', '10');
    await typeText(element<HTMLInputElement>('form input'), 'one@example.com; two@example.com');
    await typeText(element<HTMLInputElement>('form input', 1), 'three@example.com');
    await typeText(element<HTMLInputElement>('form input', 2), 'Тема');
    const body = element<HTMLTextAreaElement>('textarea');
    await typeText(body, 'Привет');
    await click('Отправить');
    expect(body.value).toBe('Привет');
    await click('Отправить');
    expect(element('[role=alert]').textContent).toContain('Offline');
    await click('Отправить');
    expect(queue).toHaveBeenLastCalledWith(
        'other',
        expect.objectContaining({ to: ['one@example.com', 'two@example.com'], undo: 10 }),
    );
    expect(element('.outbox-item').textContent).toContain('10 сек.');
    await click('Отменить');
    expect(body.value).toBe('Привет');
    await press('[type=checkbox]');
    await typeText(element<HTMLInputElement>('[type=datetime-local]'), '2027-01-13T10:00');
    await click('Запланировать');
    expect((await api.listLetters('other'))[0].due).toBe(new Date(2027, 0, 13, 10).getTime());
    await choose('dialog select', 'work');
    expect(document.querySelector('.outbox-item')).toBeNull();
    await choose('dialog select', 'other');
    expect(element('.outbox-item').textContent).toContain('10:00');
    await typeText(body, 'Другое письмо');
    await click('Отменить');
    expect(body.value).toBe('Другое письмо');
    expect(element('.outbox-kept').textContent).toContain('Тема');
    await click('Вернуть в форму');
    expect(body.value).toBe('Привет');
    await click('Вернуть в форму');
    expect(body.value).toBe('Другое письмо');
    await click('Закрыть');
    expect(document.querySelector('dialog')).toBeNull();
});

it.each([true, false])(
    'prevents undo during delivery and flags unconfirmed sends (ru=%s)',
    async (ru) => {
        const { api, snap } = await demo();
        const statuses = ['sending', 'unknown', 'failed', 'waiting'] as const;
        vi.spyOn(api, 'listLetters')
            .mockRejectedValueOnce(new Error('Unavailable'))
            .mockResolvedValue(
                statuses.map((status) => ({
                    id: status,
                    subject: status,
                    to: ['a@example.com'],
                    due: Date.now(),
                    status,
                })),
            );
        const cancel = vi
            .spyOn(api, 'cancelLetter')
            .mockRejectedValueOnce(new Error('Already sent'))
            .mockResolvedValue({ subject: 'Check', to: ['a@example.com'], cc: [], body: 'Body' });
        await render(h(OutboxButton, { snap, ru }));
        await click(ru ? 'Написать письмо и открыть исходящие' : 'Compose and view outbox');
        expect(element('[role=alert]').textContent).toContain('Unavailable');
        await tick();
        expect(element('.outbox-item').querySelector('button')).toBeNull();
        expect(element('.outbox-item', 1).textContent).toContain(
            ru ? 'Проверьте отправленные' : 'Check Sent Items',
        );
        expect(element('.outbox-item', 3).textContent).toContain(
            ru ? 'Ожидает отправки' : 'Waiting to send',
        );
        await click(ru ? 'Отменить' : 'Undo');
        expect(element('[role=alert]').textContent).toContain('Already sent');
        await click(ru ? 'Убрать' : 'Dismiss');
        expect(cancel).toHaveBeenLastCalledWith('demo', 'unknown');
        expect(element('[role=status]').textContent).toContain(ru ? 'Удалено' : 'Removed');
    },
);

it('discards the previous owner’s draft only when its own sender changes identity', async () => {
    const { snap } = await demo();
    snap.demo = false;
    snap.primaryAccountId = 'work';
    const account = {
        id: 'work',
        label: 'Work',
        phase: 'ok' as const,
        color: '#123456',
        visible: true,
    };
    const show = async (work: number, other: number) =>
        render(
            h(OutboxButton, {
                ru: false,
                snap: {
                    ...snap,
                    accounts: [
                        { ...account, ownerRevision: work },
                        { ...account, id: 'other', label: 'Other', ownerRevision: other },
                    ],
                },
            }),
        );
    await show(0, 0);
    await click('Compose and view outbox');
    await choose('dialog select', 'other');
    await typeText(element<HTMLTextAreaElement>('textarea'), 'Private notes');
    await show(1, 0);
    expect(element<HTMLTextAreaElement>('textarea').value).toBe('Private notes');
    await show(1, 1);
    expect(document.querySelector('dialog')).toBeNull();
    await click('Compose and view outbox');
    expect(element<HTMLTextAreaElement>('textarea').value).toBe('');
});

it('clears a temporary outbox read error after the next successful refresh', async () => {
    const { api, snap } = await demo();
    vi.spyOn(api, 'listLetters')
        .mockRejectedValueOnce(new Error('Outbox unavailable'))
        .mockResolvedValue([]);
    await render(h(OutboxButton, { snap, ru: false }));
    await click('Compose and view outbox');
    expect(element('[role=alert]').textContent).toContain('Outbox unavailable');
    await tick(1000);
    expect(document.querySelector('[role=alert]')).toBeNull();
});

it('keeps unsent text with its sender across default changes and closes it on sender removal', async () => {
    const { snap } = await demo();
    const first = {
        id: 'work',
        label: 'Work',
        phase: 'ok' as const,
        color: '#123456',
        visible: true,
    };
    const second = { ...first, id: 'other', label: 'Other' };
    const show = async (primaryAccountId: string, accounts: Array<typeof first>) =>
        render(h(Calendar, { snap: { ...snap, demo: false, primaryAccountId, accounts } }));
    await show(first.id, [first, second]);
    await click('Compose and view outbox');
    await typeText(element<HTMLTextAreaElement>('.outbox textarea'), 'Unsent text');
    await show(second.id, [first, second]);
    expect(element<HTMLTextAreaElement>('.outbox textarea').value).toBe('Unsent text');
    expect(element<HTMLSelectElement>('.outbox select').value).toBe(first.id);
    await show(second.id, [second]);
    expect(document.querySelector('dialog.outbox')).toBeNull();
});

it('accepts pasted display names and names a wrong address without queueing', async () => {
    const { api, snap } = await demo('lang=ru');
    const queue = vi.spyOn(api, 'queueLetter');
    await render(h(OutboxButton, { snap, ru: true }));
    await click('Написать письмо и открыть исходящие');
    const to = element<HTMLInputElement>('form input');
    await typeText(to, 'anna@example.com, petr');
    await typeText(element<HTMLInputElement>('form input', 2), 'Тема');
    await typeText(element<HTMLTextAreaElement>('textarea'), 'Текст');
    await click('Отправить');
    expect(element('[role=alert]').textContent).toBe('Проверьте адрес: petr');
    expect(queue).not.toHaveBeenCalled();
    await typeText(to, 'Петрова, Анна <anna@example.com>; Пётр <petr@example.com>');
    await click('Отправить');
    expect(queue).toHaveBeenCalledExactlyOnceWith(
        'demo',
        expect.objectContaining({ to: ['anna@example.com', 'petr@example.com'] }),
    );
});

it.each(['Close', 'Escape'])('asks before discarding an unsent message via %s', async (action) => {
    const { snap } = await demo();
    await render(h(OutboxButton, { snap, ru: false }));
    await click('Compose and view outbox');
    await typeText(element<HTMLTextAreaElement>('textarea'), 'Keep me');
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('confirm', confirm);
    const close = async () => {
        if (action === 'Close') await click('Close');
        else
            await act(async () => {
                element('dialog').dispatchEvent(new Event('cancel', { cancelable: true }));
            });
    };
    await close();
    expect(document.querySelector('textarea')?.value).toBe('Keep me');
    await close();
    expect(document.querySelector('dialog')).toBeNull();
    expect(confirm).toHaveBeenCalledTimes(2);
});

it.each([10, 20, 30])(
    'starts the undo countdown at %i seconds between timer ticks',
    async (seconds) => {
        const { snap } = await demo();
        await render(h(OutboxButton, { snap, ru: false }));
        await click('Compose and view outbox');
        await typeText(element<HTMLInputElement>('form input'), 'person@example.com');
        await typeText(element<HTMLInputElement>('form input', 2), 'Review');
        await typeText(element<HTMLTextAreaElement>('textarea'), 'Notes');
        await choose('.outbox-options select', String(seconds));
        await tick(850);
        await click('Send');
        expect(element('.outbox-item .sec').textContent).toBe(`${seconds} sec.`);
        await tick(1200);
        expect(element('.outbox-item .sec').textContent).toBe(`${seconds - 1} sec.`);
    },
);
