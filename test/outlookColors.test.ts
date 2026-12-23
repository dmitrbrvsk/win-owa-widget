import { afterEach, expect, it, vi } from 'vitest';

import { sanitizeEvents } from '../src/shared/validate';

import { connect, reply } from './owaFixture';

afterEach(() => {
    vi.useRealTimers();
});

const names = ['R & D', ...Array.from({ length: 24 }, (_, i) => `Team ${i + 1}`)];
const xml = `<categories>${names
    .map((name, i) => `<category name="${name.replace('&', '&amp;')}" color="${i}"/>`)
    .join('')}<category name="Invalid" color="25"/></categories>`;
const settings = reply(
    JSON.stringify({
        Body: {
            ResponseCode: 'NoError',
            UserConfiguration: { XmlData: Buffer.from(xml).toString('base64') },
        },
    }),
);
const from = new Date('2027-01-11T09:00:00Z');
const end = new Date('2027-01-11T12:00:00Z');
const events = reply(
    JSON.stringify({
        Body: {
            Items: names.map((name, i) => ({
                Subject: 'Sync',
                ItemId: { Id: String(i) },
                Start: from.toISOString(),
                End: end.toISOString(),
                Categories: ['Invalid', name.toLowerCase()],
            })),
        },
    }),
);
it('matches all 25 custom category presets by name per mailbox and caches the result between syncs', async () => {
    const { client, requests } = connect([
        reply(),
        reply('{"IsDefaultCalendar":true,"FolderId":{"Id":"folder"}}'),
        events,
        settings,
        events,
    ]);
    const first = await client.fetchCalendarView(from, end);
    expect(first.map((e) => e.categoryPresets?.[1])).toEqual(
        Array.from({ length: 25 }, (_, i) => i),
    );
    expect(sanitizeEvents(first)[0].categoryPresets).toEqual([-1, 0]);
    const next = await client.fetchCalendarView(from, end);
    expect(next.at(-1)?.categoryPresets).toEqual([-1, 24]);
    expect(requests().filter((req) => req.headers?.Action === 'GetUserConfiguration')).toHaveLength(
        1,
    );
});
it('keeps the calendar available when the mailbox has no category configuration', async () => {
    const { client } = connect([
        reply(),
        reply('', 404),
        events,
        reply('{"Body":{"ResponseCode":"ErrorItemNotFound"}}'),
    ]);
    expect(await client.fetchCalendarView(from, end)).toHaveLength(25);
});

it('reads the category list via EWS when the OWA action is unavailable', async () => {
    const encoded = Buffer.from(xml, 'utf8').toString('base64');
    const { client, requests } = connect([
        reply(),
        reply('', 404),
        events,
        reply('', 404),
        reply(
            `<GetUserConfigurationResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode><UserConfiguration><XmlData>${encoded}</XmlData></UserConfiguration></GetUserConfigurationResponseMessage>`,
        ),
    ]);
    const result = await client.fetchCalendarView(from, end);
    expect(result[0].categoryPresets).toEqual([-1, 0]);
    expect(requests().at(-1)?.body).toContain('UserConfigurationName Name="CategoryList"');
});
it('uses EWS for an unsupported OWA method even if Exchange returned HTTP 200', async () => {
    const data = Buffer.from(xml, 'utf8').toString('base64');
    const { client } = connect([
        reply(),
        reply('', 404),
        events,
        reply('{"Body":{"ResponseCode":"ErrorInvalidRequest"}}'),
        reply(
            `<GetUserConfigurationResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode><UserConfiguration><XmlData>${data}</XmlData></UserConfiguration></GetUserConfigurationResponseMessage>`,
        ),
    ]);
    expect((await client.fetchCalendarView(from, end))[0].categoryPresets).toEqual([-1, 0]);
});

it('keeps categories past the XML text token limit in a large EWS category list', async () => {
    const content = `<categories>${'<category name="Padding" color="1"/>'.repeat(
        500,
    )}<category name="Team 24" color="22"/></categories>`;
    const encoded = Buffer.from(content).toString('base64');
    const { client } = connect([
        reply(),
        reply('', 404),
        events,
        reply('', 404),
        reply(
            `<GetUserConfigurationResponseMessage ResponseClass="Success"><ResponseCode>NoError</ResponseCode><UserConfiguration><XmlData>${encoded}</XmlData></UserConfiguration></GetUserConfigurationResponseMessage>`,
        ),
    ]);
    const result = await client.fetchCalendarView(from, end);
    expect(result.at(-1)?.categoryPresets).toEqual([-1, 22]);
});

it('keeps the known colors while Exchange is busy and asks again a minute later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    const { client, requests } = connect([
        reply(),
        reply('', 404),
        events,
        settings,
        reply('', 404),
        events,
        reply('{"Body":{"ResponseCode":"ErrorServerBusy"}}'),
        reply('', 404),
        events,
        settings,
    ]);
    const presets = async () => (await client.fetchCalendarView(from, end))[0].categoryPresets;
    const calls = () =>
        requests().filter((req) => req.headers?.Action === 'GetUserConfiguration').length;
    expect(await presets()).toEqual([-1, 0]);
    vi.setSystemTime(start + 16 * 60_000);
    expect(await presets()).toEqual([-1, 0]);
    expect(calls()).toBe(2);
    vi.setSystemTime(start + 18 * 60_000);
    expect(await presets()).toEqual([-1, 0]);
    expect(calls()).toBe(3);
});
