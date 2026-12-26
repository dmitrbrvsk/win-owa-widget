// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Vacation } from '../src/renderer/Vacation';

import { demo, element, press } from './demoScreen';
import { click, meeting, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it.each([true, false])(
    'previews vacation changes and sends only requested actions, ru=%s',
    async (ru) => {
        const { api, snap } = await demo();
        const event = {
            ...meeting,
            start: new Date(2027, 0, 11, 10).toISOString(),
            end: new Date(2027, 0, 11, 11).toISOString(),
            accountId: undefined,
            changeKey: 'version',
            responseType: 'accepted' as const,
            isOrganizer: false,
        };
        const create = vi.spyOn(api, 'openCreateMeeting').mockResolvedValue(undefined);
        const edit = vi.spyOn(api, 'openEditMeeting').mockResolvedValue(undefined);
        const reply = vi
            .spyOn(api, 'replyToMeeting')
            .mockResolvedValue({ status: 'replied', invited: 1 });
        const auto = vi.spyOn(api, 'scheduleVacationReply');
        const mail = vi
            .spyOn(api, 'queueLetter')
            .mockResolvedValue({ id: 'i', subject: 'a', to: [], status: 'waiting', due: 1 });
        vi.spyOn(api, 'getDetails').mockResolvedValue({
            self: 'a@org.ru',
            attendees: [{ email: 'a@org.ru', name: 'A', kind: 'required', response: 'accepted' }],
        });
        await render(
            h(Vacation, {
                snap: { ...snap, events: [event, { ...event, id: 'mine', isOrganizer: true }] },
                ru,
                now: new Date(),
            }),
        );
        await click(ru ? 'Подготовка к отпуску' : 'Vacation planner');
        expect(reply).not.toHaveBeenCalled();
        await click(ru ? 'Создать событие «Нет на работе»' : 'Create out-of-office event');
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({ isAllDay: true, showAs: 'oof' }),
        );
        await click(ru ? 'Перенести…' : 'Reschedule…');
        expect(edit).toHaveBeenCalledWith('mine');
        await click(ru ? 'Проверить роли и задачи (2)' : 'Check roles and tasks (2)');
        expect(document.body.textContent).toContain(ru ? 'Обязательно 1' : 'Required 1');
        await typeText(element('dialog input.field:not([type=date])'), 'cover');
        await press('dialog input[type=checkbox]');
        await press('dialog button.danger');
        expect(reply.mock.calls[0][0].comment).toContain('cover');
        expect(reply).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'decline',
                expectedChangeKey: 'version',
                series: false,
            }),
        );
        await typeText(element('dialog input.field:not([type=date])', 1), 'office@example.org');
        await click(ru ? 'Отправить письмо…' : 'Send email…');
        expect(mail).toHaveBeenCalledOnce();
        await click(ru ? 'Автоответ внутри компании…' : 'Internal automatic reply…');
        expect(auto).toHaveBeenCalledOnce();
        await press('.schedule-block:last-child button');
        expect(create).toHaveBeenCalledTimes(2);
        await click('Закрыть / Close');
        expect(document.querySelector('dialog')).toBeNull();
    },
);
it.each([true, false])(
    'warns about partial data and drops expired or changed invitations, ru=%s',
    async (ru) => {
        const { api, snap } = await demo();
        const event = {
            ...meeting,
            accountId: 'work',
            start: new Date(2027, 0, 11, 10).toISOString(),
            end: new Date(2027, 0, 11, 11).toISOString(),
            changeKey: 'v1',
        };
        const past = {
            ...event,
            id: 'past',
            title: 'Finished already',
            start: new Date(2027, 0, 11, 7).toISOString(),
            end: new Date().toISOString(),
        };
        const show = (changeKey: string) =>
            render(
                h(Vacation, {
                    snap: {
                        ...snap,
                        demo: false,
                        primaryAccountId: 'work',
                        sync: { phase: 'error' },
                        events: [
                            { ...event, changeKey },
                            past,
                            {
                                ...event,
                                id: 'other',
                                accountId: 'other',
                                title: 'Secondary calendar',
                            },
                        ],
                    },
                    ru,
                    now: new Date(),
                }),
            );
        const reply = vi.spyOn(api, 'replyToMeeting');
        const mail = vi.spyOn(api, 'queueLetter');
        vi.spyOn(api, 'getDetails').mockRejectedValue(new Error('offline'));
        await show('v1');
        await click(ru ? 'Подготовка к отпуску' : 'Vacation planner');
        expect(document.body.textContent).not.toContain('Finished already');
        expect(document.body.textContent).not.toContain('Secondary calendar');
        expect(document.body.textContent).toContain(
            ru ? 'Период загружен не полностью' : 'Partial or stale period',
        );
        await click(ru ? 'Проверить роли и задачи (1)' : 'Check roles and tasks (1)');
        expect(document.body.textContent).toContain(
            ru ? 'Не все данные доступны' : 'Details incomplete',
        );
        await press('dialog input[type=checkbox]');
        expect(document.querySelector('dialog .danger')).not.toBeNull();
        await show('v2');
        expect(document.querySelector('dialog .danger')).toBeNull();
        await typeText(element('dialog input.field:not([type=date])', 1), 'invalid');
        await click(ru ? 'Отправить письмо…' : 'Send email…');
        expect(document.body.textContent).toContain(ru ? 'Проверьте адреса' : 'Check addresses');
        await typeText(element('dialog input[type=date]'), '2027-01-13');
        expect(element<HTMLInputElement>('dialog input[type=date]', 1).value).toBe('2027-01-13');
        await typeText(element('dialog input[type=date]', 1), '2029-01-14');
        expect(document.body.textContent).toContain(ru ? 'Проверьте даты' : 'Check dates');
        expect(mail).not.toHaveBeenCalled();
        expect(reply).not.toHaveBeenCalled();
    },
);
