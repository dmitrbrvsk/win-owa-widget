import { expect, it } from 'vitest';

import { connect, reply } from './owaFixture';

it.each([true, false])(
    'sends a silent response to the selected scope (series %s)',
    async (series) => {
        const { client, requests } = connect([
            reply(),
            reply('{"Body":{"ResponseCode":"NoError"}}'),
        ]);
        await client.respond('occurrence', 'key', 'tentative', undefined, {
            series,
            notify: false,
        });
        expect(requests()[1].url).toContain('RespondToCalendarEvent');
        const payload = JSON.parse(String(requests()[1].body)) as { Body: unknown };
        expect(payload.Body).toMatchObject({
            EventId: series
                ? { __type: 'RecurringMasterItemId:#Exchange', OccurrenceId: 'occurrence' }
                : { __type: 'ItemId:#Exchange', Id: 'occurrence' },
            Response: 'Tentative',
            SendResponse: false,
        });
    },
);
it('escapes the series comment and never retries a refused silent or series reply as ordinary mail', async () => {
    const { client, requests } = connect([
        reply(),
        reply('{"Body":{"ResponseCode":"ErrorAccessDenied"}}'),
    ]);
    await expect(
        client.respond('occurrence', 'key', 'accept', 'A < B', { series: true, notify: true }),
    ).rejects.toThrow();
    expect(requests()).toHaveLength(2);
    expect(requests()[1].body).toContain('A &lt; B');
});
