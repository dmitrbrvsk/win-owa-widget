// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { emptyForm } from '../src/renderer/create-form-state';
import { LateNotice } from '../src/renderer/late-notice';
import { MiniWidget } from '../src/renderer/mini-widget';
import { Reminder } from '../src/renderer/reminder';
import { SeriesPlanner } from '../src/renderer/series-planner';
import { TeamHours } from '../src/renderer/team-stats';
import { statsPeriod } from '../src/shared/stats';

import { choose, demo, element, press } from './demoScreen';
import { click, meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it('passes only the meeting id and delay to the dedicated action', async () => {
    const { api } = await demo();
    const warn = vi.spyOn(api, 'warnOrganizer');
    await render(
        h(LateNotice, {
            event: {
                ...meeting,
                organizerEmail: 'person@example.com',
                end: new Date(Date.now() + 60_000).toISOString(),
            },
            ru: false,
        }),
    );
    await choose('select', '15');
    await click('Running late');
    expect(warn).toHaveBeenCalledExactlyOnceWith(meeting.id, 15);
    expect(document.body.textContent).toContain('Organizer notified');
});

it('prefers the next call during another meeting, hiding actions in privacy mode', async () => {
    const { api, snap } = await demo();
    const open = vi.spyOn(api, 'openUrl').mockResolvedValue(undefined);
    const at = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
    const current = { ...meeting, start: at(-10), end: at(1), joinUrl: 'https://example.com/now' };
    const next = {
        ...meeting,
        id: 'second',
        platform: 'teams' as const,
        start: at(1),
        end: at(31),
        joinUrl: 'https://teams.microsoft.com/next',
    };
    snap.events = [current, next];
    await render(h(MiniWidget, { snap }));
    await click('Join next call');
    expect(open).toHaveBeenCalledExactlyOnceWith(next.joinUrl);
    await render(
        h(MiniWidget, { snap: { ...snap, settings: { ...snap.settings, privacyMode: true } } }),
    );
    expect(document.body.textContent).not.toContain('Review');
    expect(document.querySelector('.primary')).toBeNull();
});

it('applies a ranked series option only after selection and clears results on guest changes', async () => {
    const { snap } = await demo();
    const form = {
        ...emptyForm(),
        repeat: 'weekly' as const,
        count: 5,
        required: ['dev@example.com'],
    };
    const apply = vi.fn();
    await render(h(SeriesPlanner, { snap, form, ru: false, apply }));
    await click('Find a recurring time');
    expect(apply).not.toHaveBeenCalled();
    await press('.series-options button', 1);
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ duration: 30 }));
    await render(h(SeriesPlanner, { snap, form: { ...form, required: [] }, ru: false, apply }));
    expect(document.querySelectorAll('.series-options button')).toHaveLength(1);
});

it.each([true, false])(
    'distinguishes partial team data from zero and supports retry (ru=%s)',
    async (ru) => {
        const { api } = await demo();
        const label = ru ? 'Рассчитать человеко-часы' : 'Calculate person-hours';
        const period = statsPeriod('thisWeek', new Date());
        const calculate = vi
            .spyOn(api, 'getTeamStats')
            .mockRejectedValueOnce(new Error('Unavailable'))
            .mockResolvedValueOnce({ hours: 0, meetings: 0, total: 5, checked: 0 })
            .mockResolvedValueOnce({ hours: 1.5, meetings: 1, total: 5, checked: 4 })
            .mockResolvedValueOnce({ hours: 0, meetings: 0, total: 0, checked: 0 });
        await render(h(TeamHours, { period, ru, source: 'work' }));
        await click(label);
        expect(element('[role=alert]').textContent).toContain('Unavailable');
        await click(label);
        expect(document.querySelector('strong')).toBeNull();
        expect(element('[role=status]').textContent).toContain('0/5');
        await click(label);
        expect(element('strong').textContent).toContain(ru ? '1,5 чел.-ч' : '1.5 person-hours');
        expect(element('[role=status]').textContent).toContain('4/5');
        await click(label);
        expect(element('strong').textContent).toContain(ru ? '0 чел.-ч' : '0 person-hours');
        expect(calculate).toHaveBeenLastCalledWith(
            {
                start: new Date(period.start).toISOString(),
                end: new Date(period.end).toISOString(),
            },
            'work',
        );
    },
);

it.each([true, false])(
    'shows both call alerts and clears a stale link warning (ru=%s)',
    async (ru) => {
        const { api, snap } = await demo(ru ? 'lang=ru' : 'lang=en');
        const next = {
            ...meeting,
            id: 'next',
            start: new Date(Date.now() + 60_000).toISOString(),
            end: new Date(Date.now() + 3_600_000).toISOString(),
            organizerEmail: 'person@example.com',
        };
        const other = { ...next, id: 'other', accountLabel: 'Other' };
        vi.spyOn(api, 'getReminder').mockResolvedValue({
            events: [next, other],
            callAlerts: [
                { id: next.id, kind: 'missing' },
                { id: other.id, kind: 'switch' },
            ],
        });
        vi.spyOn(api, 'warnOrganizer').mockRejectedValueOnce(new Error('No network'));
        await render(h(Reminder, { snap: { ...snap, events: [next, other] } }));
        const missing = ru ? 'Нет ссылки на звонок' : 'No call link found';
        expect(document.body.textContent).toContain(missing);
        expect(document.body.textContent).toContain(
            ru ? 'Пора перейти к следующей встрече' : 'Your next meeting is starting',
        );
        await click(ru ? 'Я опоздаю' : 'Running late');
        expect(element('[role=alert]').textContent).toContain('No network');
        await click(ru ? 'Я опоздаю' : 'Running late');
        expect(document.body.textContent).toContain(
            ru ? 'Организатор предупрежден' : 'Organizer notified',
        );
        await render(
            h(Reminder, {
                snap: {
                    ...snap,
                    events: [
                        {
                            ...next,
                            joinUrl: 'https://teams.microsoft.com/updated',
                            platform: 'teams',
                        },
                    ],
                },
            }),
        );
        expect(document.body.textContent).not.toContain(missing);
    },
);

it.each([true, false])('explains busy and unverified dates separately (ru=%s)', async (ru) => {
    const { api, snap } = await demo();
    const form = { ...emptyForm(), repeat: 'daily' as const, count: 3 };
    vi.spyOn(api, 'getAvailability')
        .mockRejectedValueOnce(new Error('Busy server'))
        .mockImplementationOnce(async (r) => ({ ...r, slotMinutes: 30, people: [] }))
        .mockImplementation(async (r) => ({
            ...r,
            slotMinutes: 30,
            people: [],
            self: {
                email: 'me@example.com',
                digits: '0'.repeat(48) + '2'.repeat(48) + '4'.repeat(48),
            },
        }));
    await render(h(SeriesPlanner, { snap, form, ru, apply: vi.fn() }));
    const label = ru ? 'Найти время для серии' : 'Find a recurring time';
    await click(label);
    expect(element('[role=alert]').textContent).toContain('Busy server');
    await click(label);
    expect(element('[role=status]').textContent).toContain(
        ru ? 'Нет подтвержденных' : 'No verified',
    );
    await click(label);
    expect(document.body.textContent).toContain('1/3');
    expect(document.body.textContent).toContain(ru ? 'Заняты · 2027-01-12' : 'Busy · 2027-01-12');
    expect(document.body.textContent).toContain(
        ru ? 'Нет данных · 2027-01-13' : 'Unknown · 2027-01-13',
    );
});

it('never offers an old call link while a rescheduled reminder is being dismissed', async () => {
    const { api, snap } = await demo();
    const old = {
        ...meeting,
        joinUrl: 'https://example.com/previous',
        start: new Date(Date.now() + 60_000).toISOString(),
    };
    vi.spyOn(api, 'getReminder').mockResolvedValue({
        events: [old],
        callAlerts: [{ id: old.id, kind: 'switch' }],
    });
    await render(h(Reminder, { snap: { ...snap, events: [old] } }));
    expect(element('.item .primary').title).toBe('example.com');
    const moved = {
        ...old,
        start: new Date(Date.now() + 3_600_000).toISOString(),
        joinUrl: 'https://example.org/new',
    };
    await render(h(Reminder, { snap: { ...snap, events: [moved] } }));
    expect(document.querySelector('[title="example.com"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Your next meeting is starting');
});

it('does not let a free block or pending invite hide the confirmed call in the mini widget', async () => {
    const { api, snap } = await demo();
    const at = (m: number) => new Date(Date.now() + 60_000 * m).toISOString();
    const current = { ...meeting, start: at(-10), end: at(2) };
    const next = {
        ...meeting,
        id: 'next',
        title: 'Actual call',
        platform: 'teams' as const,
        joinUrl: 'https://teams.microsoft.com/next',
        start: at(2),
        end: at(30),
    };
    snap.events = [
        current,
        { ...next, id: 'free', title: 'Placeholder', start: at(1), showAs: 'free' },
        { ...next, id: 'pending', title: 'Invite', responseType: 'notResponded' },
        next,
    ];
    const open = vi.spyOn(api, 'openUrl').mockResolvedValue(undefined);
    await render(h(MiniWidget, { snap }));
    expect(element('.mini-open').textContent).toContain('Actual call');
    await click('Join next call');
    expect(open).toHaveBeenCalledExactlyOnceWith(next.joinUrl);
});

it('reuses complete availability between series searches for five minutes', async () => {
    const { api, snap } = await demo();
    const load = vi.spyOn(api, 'getAvailability');
    const form = { ...emptyForm(), repeat: 'biweekly' as const, count: 10 };
    await render(h(SeriesPlanner, { snap, form, ru: false, apply: vi.fn() }));
    await click('Find a recurring time');
    const requests = load.mock.calls.length;
    expect(requests).toBeGreaterThan(1);
    await click('Find a recurring time');
    expect(load).toHaveBeenCalledTimes(requests);
    vi.setSystemTime(Date.now() + 5 * 60_000);
    await click('Find a recurring time');
    expect(load).toHaveBeenCalledTimes(requests * 2);
});
