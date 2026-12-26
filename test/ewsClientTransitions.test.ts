import { expect, it, vi } from 'vitest';

import { client, ewsAnswer, MEETING, OwaClient, OwaError, srv } from './ewsFixtures';

it('keeps normalized connection details available through the client facade', () => {
    // Arrange
    const connection = new OwaClient({
        serverUrl: 'https://mail.example.com/',
        useWindowsAuth: true,
    });

    // Act
    const { base, host } = connection;

    // Assert
    expect(base).toBe('https://mail.example.com');
    expect(host).toBe('mail.example.com');
});

it('accepts a confirmed cancellation and treats no matching directory entry as an empty result', async () => {
    // Arrange
    const connection = client();
    const response = ewsAnswer('Error', 'ErrorNameResolutionNoResults').replaceAll(
        'CreateItem',
        'ResolveNames',
    );
    srv.reply = ({ body }) => ({
        status: 200,
        body: body.includes('ResolveNames') ? response : ewsAnswer('Success', 'NoError'),
    });

    // Act
    await connection.cancelMeeting('AAMk1', 'CK1');
    const people = await connection.resolveNames('example');

    // Assert
    expect(people).toEqual([]);
    expect(srv.calls.filter((c) => c.body.includes('CancelCalendarItem'))).toHaveLength(1);
    expect(srv.calls.some((c) => c.body.includes('ResolveNames'))).toBe(true);
});

it('splits a calendar response that exceeds the JSON limit and falls back to UTC', async () => {
    // Arrange
    const timezone = await import('../src/main/owa/timezone');
    const zone = vi.spyOn(timezone, 'windowsTimezoneId').mockResolvedValue(undefined);
    const { OwaTransport } = await import('../src/main/owa/owa-transport');
    const requests = vi.spyOn(OwaTransport.prototype, 'service');
    let views = 0;
    srv.reply = ({ url }) => {
        if (!url.includes('GetCalendarView')) return { body: '{}' };
        views += 1;
        return {
            body:
                views === 1
                    ? JSON.stringify(Array.from({ length: 6001 }, () => 0))
                    : '{"Body":{"Items":[],"IncludesLastItemInRange":true}}',
        };
    };
    try {
        // Act
        const result = await client().fetchCalendarView(
            new Date('2027-01-01T00:00:00Z'),
            new Date('2027-01-03T00:00:00Z'),
        );

        // Assert
        expect(result).toEqual([]);
        const payloads = requests.mock.calls
            .filter(([action]) => action === 'GetCalendarView')
            .map(([, payload]) => payload);
        expect(payloads).toHaveLength(3);
        expect(payloads[1]).toMatchObject({
            Body: { RangeStart: '2027-01-01T00:00:00', RangeEnd: '2027-01-02T00:00:00' },
        });
        expect(payloads[2]).toMatchObject({
            Body: { RangeStart: '2027-01-02T00:00:00', RangeEnd: '2027-01-03T00:00:00' },
        });
    } finally {
        zone.mockRestore();
        requests.mockRestore();
    }
});

it('reuses an established session when responding twice', async () => {
    // Arrange
    const connection = client();
    srv.reply = () => ({ status: 200, body: ewsAnswer('Success', 'NoError') });

    // Act
    await connection.respond('one', 'key', 'accept');
    const before = srv.calls.filter((c) => c.method === 'GET').length;
    await connection.respond('two', 'key', 'decline');

    // Assert
    expect(before).toBeGreaterThan(0);
    expect(srv.calls.filter((c) => c.method === 'GET')).toHaveLength(before);
    expect(srv.calls.filter((c) => c.url.includes('/EWS/'))).toHaveLength(2);
});

it('does not retry a create response with no Exchange error code', async () => {
    // Arrange
    const connection = client();
    srv.reply = () => ({ status: 200, body: ewsAnswer('Error') });

    // Act
    const result = connection.createMeeting(MEETING);

    // Assert
    await expect(result).rejects.toBeInstanceOf(OwaError);
    expect(srv.calls.filter((c) => c.url.includes('/EWS/'))).toHaveLength(1);
});

it('falls back to UTC for event details when the OS has no mapped zone', async () => {
    // Arrange
    const timezone = await import('../src/main/owa/timezone');
    const zone = vi.spyOn(timezone, 'windowsTimezoneId').mockResolvedValue(undefined);
    srv.reply = () => ({ body: '{"Body":{"Items":[]}}' });
    try {
        // Act
        await client().fetchDetails('event');

        // Assert
        const request = srv.calls.find((c) => c.url.includes('GetCalendarEvent'));
        expect(request?.body).toContain('"Id":"UTC"');
    } finally {
        zone.mockRestore();
    }
});

it('reuses the current session when checking availability without mailboxes', async () => {
    // Arrange
    srv.reply = () => ({ status: 200, body: '{}' });
    const connection = client();
    await connection.authenticate();
    vi.spyOn(connection, 'ownAddress').mockResolvedValue(undefined);
    const before = srv.calls.length;

    // Act
    const result = await connection.getAvailability(
        [],
        new Date('2027-01-01T10:00:00Z'),
        new Date('2027-01-01T11:00:00Z'),
    );

    // Assert
    expect(result.people).toEqual([]);
    expect(srv.calls).toHaveLength(before);
});
