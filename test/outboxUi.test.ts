// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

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
