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
