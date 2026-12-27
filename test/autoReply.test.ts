import { expect, it, vi } from 'vitest';

import { disableAutoReply, readAutoReply } from '../src/main/owa/vacation-reply';

const settings = (state: string, end = '2999-01-01T00:00:00Z') =>
    `<t:OofSettings><t:OofState>${state}</t:OofState><t:ExternalAudience>Known</t:ExternalAudience><t:Duration><t:StartTime>2020-01-01T00:00:00Z</t:StartTime><t:EndTime>${end}</t:EndTime></t:Duration><t:InternalReply xml:lang="ru"><t:Message>&lt;p&gt;В отпуске &amp;amp; не читаю&lt;/p&gt;</t:Message></t:InternalReply><t:ExternalReply><t:Message/></t:ExternalReply></t:OofSettings>`;
const answer = (op: string, body = '') => ({
    text: () =>
        `<s:Envelope><s:Body><m:${op}UserOofSettingsResponse><m:ResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode></m:ResponseMessage>${body}</m:${op}UserOofSettingsResponse></s:Body></s:Envelope>`,
});
const server = (got: string) =>
    vi.fn().mockResolvedValueOnce(answer('Get', got)).mockResolvedValue(answer('Set'));

it('reads the state, the period and the text of the automatic reply', async () => {
    const ews = server(settings('Scheduled'));

    await expect(readAutoReply({ ews }, 'a@x.com')).resolves.toEqual({
        state: 'scheduled',
        start: '2020-01-01T00:00:00Z',
        end: '2999-01-01T00:00:00Z',
        message: 'В отпуске & не читаю',
        external: true,
    });
});

it('takes a period that is over for a reply that is off', async () => {
    const ews = server(settings('Scheduled', '2021-01-01T00:00:00Z'));

    await expect(readAutoReply({ ews }, 'a@x.com')).resolves.toMatchObject({ state: 'off' });
});

it('turns the reply off and leaves everything else as it was', async () => {
    const ews = server(settings('Enabled'));
    const guard = vi.fn();

    await disableAutoReply({ ews }, 'a@x.com', guard);

    const sent = ews.mock.calls[1][0] as string;
    expect(sent).toContain(
        settings('Disabled')
            .replaceAll(/<\/?t:OofSettings>/g, '')
            .replace(' xml:lang="ru"', '')
            .replace('<t:Message/>', '<t:Message></t:Message>'),
    );
    expect(ews.mock.calls[1][4]).toEqual({ check: guard });
});

it('writes nothing when the reply is already off', async () => {
    const ews = server(settings('Disabled'));

    await disableAutoReply({ ews }, 'a@x.com', vi.fn());

    expect(ews).toHaveBeenCalledOnce();
});

it.each([
    settings('Unknown'),
    settings('Enabled').replace('Known', 'Everyone'),
    '<t:OofSettings></t:OofSettings>',
    settings('Enabled').replace('</t:OofSettings>', ''),
])('writes nothing after an answer it cannot keep whole: %#', async (got) => {
    const ews = server(got);

    await expect(disableAutoReply({ ews }, 'a@x.com', vi.fn())).rejects.toThrow();
    expect(ews).toHaveBeenCalledOnce();
});
