import { expect, it, vi } from 'vitest';
import { MailTools } from '../src/main/mcp/toolsMail';
import { event } from './mcpCatalogFixtures';
import { context, deps, mailAccess } from './mcpMailEnv';

it('prioritizes requests, closes search sessions and hides disallowed titles', async () => {
    const api = deps();
    const ctx = context(mailAccess({ allowTitles: false, allowHistory: true }));
    const start = new Date(Date.now() - 86400000).toISOString();
    const end = new Date(Date.now() - 80000000).toISOString();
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
