import { expect, it, vi } from 'vitest';

import { OwaError } from '../src/main/owa/errors';

import { allAccess, call, setup } from './mcpCalendarEnv';
import { event, UUID } from './mcpCatalogFixtures';

it('briefs the remaining local day, ranks preparation tasks and respects separate calendar grants', async () => {
    const now = new Date(2027, 0, 11, 9);
    const at = (hour: number) => new Date(2027, 0, 11, hour).toISOString();
    const review = event({
        accountId: 'work',
        id: 'exchange-id',
        title: 'API review',
        start: at(11),
        end: at(12),
        responseType: 'organizer',
        isOrganizer: true,
        bodyPreview: 'Bring a design',
    });
    const hidden = event({
        ...review,
        id: 'other',
        accountId: 'other',
        title: 'Secret',
        bodyPreview: 'Private',
        responseType: 'accepted',
        isOrganizer: false,
        start: at(10),
    });
    const env = setup(
        {
            events: [
                review,
                hidden,
                { ...review, id: 'old', start: at(7), end: at(8) },
                { ...review, id: 'declined', responseType: 'declined' },
                { ...review, id: 'cancelled', isCancelled: true },
                { ...review, id: 'future', start: at(25), end: at(26) },
            ],
        },
        allAccess(),
        { scopes: { work: allAccess(), other: { enabled: true, allowTitles: false } } },
    );
    env.deps.now = () => now;
    const result = await call('get_morning_briefing', {}, env);
    expect(result?.meetings).toMatchObject([
        {
            title: 'API review',
            suggestions: ['prepare_agenda', 'resolve_overlap', 'check_call_link'],
            agenda_preview: 'Bring a design',
        },
        { suggestions: ['resolve_overlap'] },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/exchange-id|Secret|Private/);
    env.view.privacyMode = true;
    expect(JSON.stringify(await call('get_morning_briefing', {}, env))).not.toMatch(
        /API review|Bring a design|check_call_link/,
    );
});

it('finds a past discussion by words in its description with evidence and reusable event id', async () => {
    const env = setup({ events: [event({ title: 'Weekly', end: '2026-10-16T09:30:00Z' })] });
    vi.mocked(env.deps.details).mockResolvedValue({
        attendees: [],
        bodyText: 'Обсудили переход на новую версию API. Собрать риски.',
    });
    const result = await call(
        'search_meeting_context',
        { query: 'переход на новую версию API' },
        env,
    );
    expect(result?.matches).toMatchObject([
        {
            title: 'Weekly',
            source: 'description',
            snippet: expect.stringContaining('переход') as unknown,
            event_id: expect.stringMatching(UUID) as unknown,
        },
    ]);
    env.view.privacyMode = true;
    await expect(call('search_meeting_context', { query: 'API' }, env)).rejects.toMatchObject({
        code: 'unavailable',
    });
    expect(env.deps.details).toHaveBeenCalledOnce();
});

it('never loads forbidden descriptions or matches text hidden by grants', async () => {
    const env = setup(
        { events: [event({ bodyPreview: 'Hidden', end: '2026-10-16T09:30:00Z' })] },
        { enabled: true, allowTitles: true },
    );
    expect(await call('search_meeting_context', { query: 'Hidden' }, env)).toMatchObject({
        matches: [],
    });
    expect(env.deps.details).not.toHaveBeenCalled();
});

it('continues past unavailable descriptions and combines keywords in title and agenda', async () => {
    const env = setup({
        events: [
            event({ id: 'recent', title: 'Sync' }),
            event({
                id: 'past',
                title: 'Новая версия API',
                start: '2026-10-15T10:00:00Z',
                end: '2026-10-15T11:00:00Z',
                bodyPreview: 'Планируем переход в декабре',
            }),
        ],
    });
    vi.mocked(env.deps.details).mockRejectedValue(new Error('private-error'));
    const args = { query: 'переход API', limit: 1 };
    const first = await call('search_meeting_context', args, env);
    expect(first).toMatchObject({ matches: [], unavailable: 1, next_offset: 1 });
    expect(JSON.stringify(first)).not.toContain('private-error');
    expect(
        await call('search_meeting_context', { ...args, offset: first?.next_offset }, env),
    ).toMatchObject({ matches: [{ source: 'preview', title: 'Новая версия API' }] });
    expect(env.deps.details).toHaveBeenCalledOnce();
});

it('flags back-to-back preparation and only issues an id for the requested result', async () => {
    const env = setup({
        events: [
            event({ id: 'first', location: 'Room' }),
            event({
                id: 'next',
                responseType: 'tentative',
                start: '2026-10-16T10:00:00Z',
                end: '2026-10-16T11:00:00Z',
            }),
        ],
    });
    const ids = vi.spyOn(env.ctx.ids, 'idFor');
    expect(await call('get_morning_briefing', { limit: 1 }, env)).toMatchObject({
        total: 2,
        truncated: true,
        meetings: [
            {
                suggestions: [
                    'confirm_attendance',
                    'prepare_before_previous_meeting',
                    'check_call_link',
                ],
            },
        ],
    });
    expect(ids).toHaveBeenCalledOnce();
});

it('finds an attended meeting marked free without adding it to the busy briefing', async () => {
    const env = setup({ events: [event({ title: 'API migration', showAs: 'free' })] });
    expect(await call('get_morning_briefing', {}, env)).toMatchObject({ total: 0 });
    expect(await call('search_meeting_context', { query: 'API migration' }, env)).toMatchObject({
        matches: [{ title: 'API migration' }],
    });
});

it('distinguishes API version numbers including single digits in search', async () => {
    const env = setup(
        {
            events: [
                event({ id: '1', title: 'API 1' }),
                event({ id: '2', title: 'API 2' }),
                event({ id: '12', title: 'API 12' }),
            ],
        },
        { enabled: true, allowTitles: true },
    );
    expect(await call('search_meeting_context', { query: 'API 2' }, env)).toMatchObject({
        matches: [{ title: 'API 2' }],
    });
});

it('searches the full loaded description and returns a bounded excerpt near a late hit', async () => {
    const env = setup();
    vi.mocked(env.deps.details).mockResolvedValue({
        attendees: [],
        bodyText: `${'note '.repeat(5000)}API migration`,
    });
    const result = await call('search_meeting_context', { query: 'API migration' }, env);
    expect(result).toMatchObject({
        matches: [{ snippet: expect.stringMatching(/^.{0,480}API migration$/) as unknown }],
    });
});

it('shows evidence for both keywords when a long agenda separates the terms', async () => {
    const env = setup();
    vi.mocked(env.deps.details).mockResolvedValue({
        attendees: [],
        bodyText: `API changes ${'note '.repeat(400)}migration plan`,
    });
    const result = await call('search_meeting_context', { query: 'API migration' }, env);
    expect(result).toMatchObject({
        matches: [
            { snippet: expect.stringMatching(/^API changes.{0,470}migration plan$/) as unknown },
        ],
    });
});

it('stops issuing detail requests after Exchange throttles the search', async () => {
    const env = setup({ events: [event({ id: 'a' }), event({ id: 'b' })] });
    vi.mocked(env.deps.details).mockRejectedValue(new OwaError('server', 'sensitive', 429));
    await expect(call('search_meeting_context', { query: 'API' }, env)).rejects.toMatchObject({
        code: 'unavailable',
    });
    expect(env.deps.details).toHaveBeenCalledOnce();
});

it('distinguishes missing calendar text permissions from a genuine empty search', async () => {
    const env = setup({}, { enabled: true, allowTitles: false, allowDetails: false });
    await expect(call('search_meeting_context', { query: 'Planning' }, env)).rejects.toMatchObject({
        code: 'setting_disabled',
    });
    expect(env.deps.details).not.toHaveBeenCalled();
});
