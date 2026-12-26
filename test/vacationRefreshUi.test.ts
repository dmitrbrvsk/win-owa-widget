// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Vacation } from '../src/renderer/vacation';
import { type CalendarEvent } from '../src/shared/types';

import { demo, element, press } from './demoScreen';
import { click, meeting, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

const invite: CalendarEvent = {
    ...meeting,
    id: 'stable',
    accountId: 'work',
    changeKey: 'v1',
    start: new Date(2027, 0, 11, 10).toISOString(),
    end: new Date(2027, 0, 11, 11).toISOString(),
};

async function planner(events: CalendarEvent[], ru = false) {
    const { api, snap } = await demo();
    const show = (items: CalendarEvent[]) =>
        render(
            h(Vacation, {
                snap: { ...snap, primaryAccountId: 'work', events: items },
                ru,
                now: new Date(),
            }),
        );
    await show(events);
    await click(ru ? 'Подготовка к отпуску' : 'Vacation planner');
    return { api, show };
}

it('keeps only the declined revision disabled and requires a fresh selection after rescheduling', async () => {
    const { api, show } = await planner([invite]);
    const reply = vi
        .spyOn(api, 'replyToMeeting')
        .mockResolvedValue({ status: 'replied', invited: 1 });
    const checkbox = 'dialog input[type=checkbox]';
    await press(checkbox);
    await press('dialog button.danger');
    await show([{ ...invite }]);
    expect(element<HTMLInputElement>(checkbox).disabled).toBe(true);
    await show([{ ...invite, responseType: 'declined' }]);
    expect(document.querySelector(checkbox)).toBeNull();

    await show([
        {
            ...invite,
            changeKey: 'v2',
            responseType: 'notResponded',
            start: new Date(2027, 0, 11, 13).toISOString(),
            end: new Date(2027, 0, 11, 14).toISOString(),
        },
    ]);
    const box = element<HTMLInputElement>(checkbox);
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(false);
    expect(reply).toHaveBeenCalledOnce();
    await press(checkbox);
    await press('dialog button.danger');
    expect(reply.mock.calls.map(([r]) => r.expectedChangeKey)).toEqual(['v1', 'v2']);
});

it('retries only failed inspections on demand, even after a refresh with the same change key', async () => {
    const events = [invite, { ...invite, id: 'another' }];
    const { api, show } = await planner(events);
    const details = vi
        .spyOn(api, 'getDetails')
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ attendees: [] });
    await click('Check roles and tasks (2)');
    expect(document.body.textContent).toContain('Details incomplete');
    await show(events.map((e) => ({ ...e })));
    expect(details).toHaveBeenCalledTimes(2);
    await click('Check roles and tasks (1)');
    expect(details.mock.calls.map(([id]) => id)).toEqual(['stable', 'another', 'stable']);
    expect(document.body.textContent).not.toContain('Details incomplete');
    expect(document.body.textContent).not.toContain('Check roles and tasks');
});

it('checks new invitations before retrying a failed batch of 20', async () => {
    const { api } = await planner(
        Array.from({ length: 21 }, (_, i) => ({ ...invite, id: String(i) })),
    );
    const extras = vi.spyOn(api, 'getMeetingExtras').mockRejectedValue(new Error('offline'));
    await click('Check roles and tasks (20)');
    expect(extras).toHaveBeenCalledTimes(20);
    await click('Check roles and tasks (20)');
    expect(extras.mock.calls[20][1]).toBe('20');
    expect(extras).toHaveBeenCalledTimes(40);
});

it.each([true, false])('distinguishes a changed draft from a saved reply, ru=%s', async (ru) => {
    const { api } = await planner([], ru);
    const schedule = vi.spyOn(api, 'scheduleVacationReply').mockResolvedValue(true);
    const saved = ru ? 'Автоответ настроен' : 'Reply scheduled';
    const warning = ru ? 'Измените автоответ в OWA' : 'Edit the reply in OWA';
    await click(ru ? 'Автоответ внутри компании…' : 'Internal automatic reply…');
    expect(document.body.textContent).toContain(saved);
    const message = element<HTMLTextAreaElement>('dialog textarea');
    const original = message.value;
    await typeText(message, 'Changed');
    expect(document.body.textContent).not.toContain(saved);
    expect(document.body.textContent).toContain(warning);
    await typeText(message, original);
    expect(document.body.textContent).toContain(saved);
    expect(document.body.textContent).not.toContain(warning);
    await typeText(element('dialog input.field:not([type=date])'), 'Cover');
    expect(document.body.textContent).toContain(warning);
    await typeText(element('dialog input.field:not([type=date])'), '');
    expect(document.body.textContent).toContain(saved);
    await typeText(element('dialog input[type=date]', 1), '2027-01-13');
    expect(document.body.textContent).toContain(warning);
    await typeText(element('dialog input[type=date]', 1), '2027-01-11');
    expect(document.body.textContent).toContain(saved);
    expect(schedule).toHaveBeenCalledOnce();
    expect(schedule.mock.calls[0][1].message).toBe(original);
});
