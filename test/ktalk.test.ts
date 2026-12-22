import { expect, it, vi } from 'vitest';

import { newRoom } from '../src/main/ktalk';
import { conferenceView, parseConference } from '../src/shared/conference';

const network = vi.hoisted(() => ({
    partition: vi.fn(),
    ntlm: vi.fn(),
    fetch: vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(),
}));
vi.mock('electron', () => ({
    session: {
        fromPartition: (...args: unknown[]) => {
            network.partition(...args);
            return { allowNTLMCredentialsForDomains: network.ntlm, fetch: network.fetch };
        },
    },
}));

const config = { mode: 'ktalk', space: 'demo.ktalk.ru', token: 'talkusr.test-token' };
it('binds personal tokens to a strict Talk domain without returning credentials', () => {
    for (const space of [
        'org.ktalk.ru.evil.ru',
        'evil.ru',
        'x@org.ktalk.ru',
        'team.ktalk.ru:8080',
        'team.ktalk.ru/other',
    ])
        expect(() => parseConference({ ...config, space })).toThrow();
    expect(conferenceView(parseConference(config))).toEqual({
        mode: 'ktalk',
        target: config.space,
    });
    expect(() => parseConference({ mode: 'link', url: 'http://example.org/call' })).toThrow();
});
it('creates independent rooms with no meeting data and never follows redirects', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 201 }));
    const url = await newRoom(config, send);
    expect(url).toMatch(/^https:\/\/demo\.ktalk\.ru\/[a-f0-9-]{36}$/);
    expect(await newRoom(config, send)).not.toBe(url);
    expect(send.mock.calls[0][1]).toMatchObject({
        method: 'PUT',
        redirect: 'error',
        headers: { 'X-Auth-Token': config.token },
    });
    expect(send.mock.calls[0][1]?.body).not.toContain(config.token);
    send.mockRejectedValueOnce(new Error(config.token));
    await expect(newRoom(config, send)).rejects.toThrow(/Check Talk/);
    expect(send).toHaveBeenCalledTimes(3);
});
it('sends the personal key through the app network stack in a cookie-less session without Windows auth', async () => {
    network.fetch.mockResolvedValueOnce(new Response(null, { status: 201 }));
    const url = await newRoom(config);
    expect(url).toMatch(/^https:\/\/demo\.ktalk\.ru\/[a-f0-9-]{36}$/);
    expect(network.partition).toHaveBeenCalledWith('ktalk', { cache: false });
    expect(network.ntlm).toHaveBeenCalledWith('');
    expect(network.fetch).toHaveBeenCalledOnce();
    expect(network.fetch.mock.calls[0][1]).toMatchObject({
        method: 'PUT',
        credentials: 'omit',
        redirect: 'error',
    });
    expect(network.fetch.mock.calls[0][0]).toMatch(/^https:\/\/demo\.ktalk\.ru\/api\/rooms\//);
});
