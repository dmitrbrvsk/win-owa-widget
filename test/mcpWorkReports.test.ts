import { expect, it, vi } from 'vitest';

import { MailTools } from '../src/main/mcp/toolsMail';

import { event } from './mcpCatalogFixtures';
import { context, deps, mailAccess } from './mcpMailEnv';

it('prioritizes requests, closes search sessions and hides disallowed titles', async () => {
    const api = deps();
    const ctx = context(mailAccess({ allowTitles: false, allowHistory: true }));
    const start = new Date(Date.now() - 86_400_000).toISOString();
    const end = new Date(Date.now() - 80_000_000).toISOString();
    api.history = vi.fn(async () => [event({ title: 'Hidden title', start, end })]);
    const row = (await api.conversations('inbox', undefined, false, 1)).conversations[0];
    const search = await api.search({ text: '', from: [] }, 0, 10);
    search.page = {
        ...search.page,
        moreAvailable: true,
        rowCount: 1,
        conversations: [{ ...row, lastDelivery: start, preview: 'Please respond?' }],
    };
    vi.mocked(api.search).mockResolvedValue(search);
    const result = await new MailTools(api).handle('catch_up', {}, ctx);
    expect(result?.priorities).toHaveLength(1);
    expect(result?.calendar).toMatchObject({ source: 'exchange', total: 1 });
    expect(JSON.stringify(result)).not.toContain('Hidden title');
    expect(api.endSearch).toHaveBeenCalled();
});
it('does not request Exchange calendar history without a separate grant', async () => {
    const api = deps();
    api.history = vi.fn(async () => []);
    const report = await new MailTools(api).handle('catch_up', {}, context());
    expect(report).toMatchObject({ partial: true, calendar: { source: 'loaded' } });
    expect(api.history).not.toHaveBeenCalled();
});
it('limits the report to the chosen calendar and uses a Monday boundary', async () => {
    const api = deps();
    const ctx = context();
    ctx.view.allowedAccounts = new Set(['a', 'b']);
    ctx.view.primaryAccountId = 'a';
    ctx.mailAccounts = new Map([
        ['a', 'publicA'],
        ['b', 'publicB'],
    ]);
    const date = new Date(Date.now() - 86_400_000 * 5);
    date.setHours(10, 0, 0, 0);
    const start = date.toISOString();
    const end = new Date(date.getTime() + 3_600_000).toISOString();
    ctx.view.events = [
        event({ start, end, title: 'Visible', accountId: 'b' }),
        event({ start, end, title: 'Secret', accountId: 'a' }),
    ];
    const localDay = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
    ].join('-');
    const result = await new MailTools(api).handle(
        'get_weekly_review',
        { week_of: localDay, account_id: 'publicB' },
        ctx,
    );
    expect(result?.calendar).toMatchObject({ total: 1, planned_minutes: 60 });
    expect(JSON.stringify(result)).not.toContain('Secret');
    expect(new Date(String(result?.start)).getDay()).toBe(1);
    expect(vi.mocked(api.search).mock.calls.map((call) => call[3])).toEqual(['b', 'b']);
    expect(api.send).not.toHaveBeenCalled();
});
