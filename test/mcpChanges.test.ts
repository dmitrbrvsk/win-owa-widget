import { describe, expect, it } from 'vitest';

import { ChangeFeed } from '../src/main/mcp/change-feed';

import { event } from './mcpCatalogFixtures';

describe('MCP change feed', () => {
    it('reports no changes on the first observation and diffs later ones', () => {
        const feed = new ChangeFeed();
        const a = event({ id: 'a', title: 'One' });
        feed.observe([a]);
        const first = feed.read(undefined, 50);
        expect(first).toMatchObject({ reset: true, resetReason: 'no_cursor', changes: [] });

        const b = event({
            id: 'b',
            title: 'Two',
            start: '2026-10-16T11:00:00Z',
            end: '2026-10-16T12:00:00Z',
        });
        const moved = { ...a, start: '2026-10-16T09:30:00Z', end: '2026-10-16T10:30:00Z' };
        feed.observe([moved, b], 1000);
        const second = feed.read(first.cursor, 50);
        expect(second.reset).toBe(false);
        expect(second.changes.map((c) => c.type)).toEqual(['event_updated', 'event_created']);
        expect(second.changes[0].changed).toEqual(['time']);

        feed.observe([b], 2000);
        const third = feed.read(second.cursor, 50);
        expect(third.changes.map((c) => c.type)).toEqual(['event_removed']);
        expect(third.changes[0].eventId).toBe('a');
    });

    it('resets on a foreign cursor, an old cursor and after reset()', () => {
        const feed = new ChangeFeed();
        feed.observe([event()]);
        const seed = feed.read(undefined, 50);
        feed.observe([event({ title: 'Changed' })]);
        expect(feed.read(seed.cursor, 50).changes).toHaveLength(1);
        expect(feed.read('other:0', 50)).toMatchObject({ reset: true, resetReason: 'restarted' });
        const after = feed.read(seed.cursor, 50).cursor;
        feed.reset();
        feed.observe([event()]);
        expect(feed.read(after, 50)).toMatchObject({ reset: true, resetReason: 'restarted' });
        expect(feed.read(seed.cursor, 0)).toMatchObject({ reset: true });
    });

    it('expires old changes and reports has_more across pages', () => {
        const feed = new ChangeFeed();
        feed.observe([]);
        const seed = feed.read(undefined, 50).cursor;
        const batch = Array.from({ length: 200 }, (_, i) =>
            event({ id: `e-${i}`, start: '2026-10-16T09:00:00Z', end: '2026-10-16T10:00:00Z' }),
        );
        feed.observe(batch, 1000);
        const page = feed.read(seed, 50);
        expect(page.reset).toBe(false);
        expect(page.changes).toHaveLength(50);
        expect(page.hasMore).toBe(true);
        const rest = feed.read(page.cursor, 600);
        expect(rest.changes).toHaveLength(150);
        expect(rest.hasMore).toBe(false);

        feed.reset();
        feed.observe([]);
        const fresh = feed.read(undefined, 50).cursor;
        feed.observe(batch, 1000);
        expect(feed.read('other:0', 50)).toMatchObject({ reset: true, resetReason: 'restarted' });
        expect(feed.read(fresh, 50).changes).toHaveLength(50);
    });
});
