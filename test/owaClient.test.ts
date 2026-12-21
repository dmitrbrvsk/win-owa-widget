import { expect, it } from 'vitest';

import { OwaError } from '../src/main/owa/errors';

import { connect, reply, send, serverUrl } from './owaFixture';

const form =
    '<form method="POST" action="/owa/auth.owa" name="logonForm"><input name="flags" value="4"><input type="password" name="password"></form>';
const credentials = { username: 'test-user', password: 'fixture' };
const from = new Date('2027-01-11T09:00:00Z');
const until = new Date('2027-01-11T10:00:00Z');
const meeting = {
    title: 'Review',
    start: from.toISOString(),
    end: until.toISOString(),
    location: '',
    body: '',
    requiredAttendees: [],
    optionalAttendees: [],
    recurrence: { kind: 'none' } as const,
};
const xml = (code = 'NoError') =>
    `<m:CreateItemResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"><m:ResponseMessages><m:CreateItemResponseMessage ResponseClass="${
        code === 'NoError' ? 'Success' : 'Error'
    }"><m:ResponseCode>${
        code
    }</m:ResponseCode></m:CreateItemResponseMessage></m:ResponseMessages></m:CreateItemResponse>`;
it('shares concurrent sign-in and clears the ephemeral session on disposal', async () => {
    // Arrange
    const { client, stages, session, cookies } = connect([reply('')]);
    cookies.mockResolvedValue([{ domain: '.example.org', value: 'fixture' }]);

    // Act
    await Promise.all([client.authenticate(), client.authenticate()]);
    client.dispose();
    client.dispose();
    const after = await client.authenticate().catch((e: unknown) => e);

    // Assert
    expect(send).toHaveBeenCalledOnce();
    expect(stages.mock.calls).toEqual([['server'], ['certificate'], ['auth']]);
    expect(session.clearStorageData).toHaveBeenCalledWith({ storages: ['cookies'] });
    expect(after).toMatchObject({ kind: 'other' });
});

it.each([401, 403, 404, 410, 429, 500, 503, 200])(
    'reports HTTP %i during initial sign-in',
    async (status) => {
        // Arrange
        const { client } = connect([reply('', status)], { useWindowsAuth: false });

        // Act
        const error = await client.authenticate().catch((e: unknown) => e);

        // Assert
        expect(error).toMatchObject({ status, kind: status === 401 ? 'auth' : 'server' });
        if (status === 429 || status === 503)
            expect((error as OwaError).retryAt).toBeGreaterThan(Date.now());
    },
);

it.each(['direct', 'fallback', 'reload'] as const)(
    'uses the recognized OWA form and waits for a session (%s)',
    async (mode) => {
        // Arrange
        const login = reply(form, 200, '/owa/auth/logon.aspx');
        const { client, requests } = connect(
            [
                ...(mode === 'fallback' ? [reply('')] : []),
                login,
                ...(mode === 'reload' ? [reply('')] : []),
                reply(),
            ],
            credentials,
        );

        // Act
        await client.authenticate();
        const posts = requests().filter((req) => req.method === 'POST');

        // Assert
        expect(posts).toHaveLength(1);
        expect(posts[0].url).toBe(`${serverUrl}/owa/auth.owa`);
        expect(requests()).toHaveLength(mode === 'direct' ? 2 : 3);
    },
);

it.each([401, 440, 200])('does not resubmit a rejected form after HTTP %i', async (status) => {
    // Arrange
    const { client, requests } = connect(
        [reply(form, 200, '/owa/auth/logon.aspx'), reply('', status), reply('')],
        credentials,
    );

    // Act
    const error = await client.authenticate().catch((e: unknown) => e);

    // Assert
    expect(error).toMatchObject({ kind: status === 200 ? 'server' : 'auth', status });
    expect(requests().filter((req) => req.method === 'POST')).toHaveLength(1);
});

it.each(['<form action="/other">', '', '<form action="https://invalid">'])(
    'does not submit data to an unknown login form %#',
    async (html) => {
        // Arrange
        const { client, requests } = connect([reply(''), reply(html)], credentials);

        // Act
        const error = await client.authenticate().catch((e: unknown) => e);

        // Assert
        expect(error).toMatchObject({ kind: 'server' });
        expect(requests().every((req) => !req.method)).toBe(true);
    },
);

it('re-authenticates once on an expired session and refreshes the header', async () => {
    // Arrange
    const { client, requests } = connect([
        reply(),
        reply('', 440),
        reply('{"canary":"renewed"}'),
        reply('{"Body":{"RequiredAttendees":[]}}'),
    ]);

    // Act
    const result = await client.fetchDetails('id', 'key');
    const last = requests().at(-1)!;

    // Assert
    expect(result.attendees).toEqual([]);
    expect(last.headers?.['X-OWA-CANARY']).toBe('renewed');
    expect(last.headers?.Action).toBe('GetCalendarEvent');
    expect(last.body).toContain('id');
});

it.each([401, 502])('limits details retries after HTTP %i', async (status) => {
    // Arrange
    const { client } = connect([reply(), reply('', 401), reply(), reply('invalid', status)]);

    // Act
    const error = await client.fetchDetails('id').catch((e: unknown) => e);

    // Assert
    expect(error).toMatchObject({ kind: status === 401 ? 'auth' : 'server', status });
    expect(send).toHaveBeenCalledTimes(4);
});

it('reads an empty calendar when folder discovery is unavailable', async () => {
    // Arrange
    const { client, requests } = connect([reply(), reply('', 404), reply('{"Body":{"Items":[]}}')]);

    // Act
    const events = await client.fetchCalendarView(from, until, new AbortController().signal);

    // Assert
    expect(events).toEqual([]);
    expect(requests().at(-1)?.headers?.Action).toBe('GetCalendarView');
});

it.each(['personal', 'invite', 'all-day'] as const)(
    'only retries a time zone refusal for personal timed meetings (%s)',
    async (kind) => {
        // Arrange
        const { client } = connect([reply(), reply(xml('ErrorInvalidTimeZone')), reply(xml())]);
        const input = {
            ...meeting,
            isAllDay: kind === 'all-day',
            requiredAttendees: kind === 'invite' ? ['guest@example.org'] : [],
        };

        // Act
        const result = await client.createMeeting(input).catch((e: unknown) => e);

        // Assert
        if (kind === 'personal') expect(result).toBeUndefined();
        else expect(result).toMatchObject({ kind: 'server', detail: 'ErrorInvalidTimeZone' });
        expect(send).toHaveBeenCalledTimes(kind === 'personal' ? 3 : 2);
    },
);

it('does not repeat a write whose delivery cannot be confirmed', async () => {
    // Arrange
    const { client } = connect([reply(), new OwaError('network', 'offline')]);

    // Act
    const error = await client.createMeeting(meeting).catch((e: unknown) => e);

    // Assert
    expect(String(error)).toContain('могла быть создана');
    expect(send).toHaveBeenCalledTimes(2);
});

it('retries an RSVP without the stale change key', async () => {
    // Arrange
    const { client, requests } = connect([reply(), reply(xml('ErrorStaleObject')), reply(xml())]);

    // Act
    await client.respond('id', 'old-key', 'accept');
    const calls = requests();

    // Assert
    expect(calls).toHaveLength(3);
    expect(calls[1].body).toContain('old-key');
    expect(calls[2].body).not.toContain('old-key');
});

it.each(['create', 'cancel', 'respond', 'resolve'] as const)(
    'surfaces Exchange rejection of %s',
    async (operation) => {
        // Arrange
        const { client } = connect([reply(), reply(xml('ErrorAccessDenied'), 500)]);
        const actions = {
            create: () => client.createMeeting(meeting),
            cancel: () => client.cancelMeeting('id', 'key'),
            respond: () => client.respond('id', undefined, 'decline'),
            resolve: () => client.resolveNames('user'),
        };

        // Act
        const result = await actions[operation]().catch((e: unknown) => e);

        // Assert
        expect(result).toMatchObject({ kind: 'server' });
        expect(send).toHaveBeenCalledTimes(2);
    },
);

it.each([401, 502])('handles repeated transport refusal for EWS (%i)', async (status) => {
    // Arrange
    const { client } = connect([reply(), reply('', 401), reply(), reply('', status)]);

    // Act
    const error = await client.resolveNames('person').catch((e: unknown) => e);

    // Assert
    expect(error).toMatchObject({ kind: status === 401 ? 'auth' : 'server', status });
    expect(send).toHaveBeenCalledTimes(4);
});
