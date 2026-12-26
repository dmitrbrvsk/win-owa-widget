import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { inspectCertificate } from '../src/main/owa/certificate-probe';

const host = 'mail.example.test:8443';
const load = vi.fn<() => Promise<string>>();
const views: TestContents[] = [];
const decision = vi.fn();

// eslint-disable-next-line unicorn/prefer-event-target -- Match the Electron WebContents API.
class TestContents extends EventEmitter {
    closed = false;
    isDestroyed = () => this.closed;
    stop = vi.fn();
    close() {
        this.closed = true;
        this.emit('destroyed');
    }
    async loadURL(url: string) {
        const fingerprint = await load();
        this.emit(
            'certificate-error',
            { preventDefault: vi.fn() },
            url,
            'net::ERR_CERT_AUTHORITY_INVALID',
            { fingerprint, validExpiry: 2_000_000_000 },
            decision,
            true,
        );
        throw new Error('Rejected handshake');
    }
}

vi.mock('electron', () => ({
    session: {
        fromPartition: () => ({
            allowNTLMCredentialsForDomains: vi.fn(),
            setCertificateVerifyProc: vi.fn(),
        }),
    },
    WebContentsView: function TestView() {
        const webContents = new TestContents();
        views.push(webContents);
        return { webContents };
    },
}));

beforeEach(() => {
    vi.useFakeTimers();
    load.mockReset();
    decision.mockClear();
    views.length = 0;
});
afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
});

it('reuses one view across rejections, observes rotation and releases the idle view', async () => {
    for (const fingerprint of ['A', 'B', 'A']) {
        load.mockResolvedValueOnce(fingerprint);
        // eslint-disable-next-line no-await-in-loop -- Reuse requires sequential navigations.
        const observed = await inspectCertificate(host);
        expect(observed?.fingerprint).toBe(fingerprint);
    }
    expect(decision.mock.calls).toEqual([[false], [false], [false]]);
    expect(views).toHaveLength(1);
    expect(views[0].listenerCount('certificate-error')).toBe(0);
    vi.advanceTimersByTime(2000);
    expect(views[0].closed).toBe(true);
});

it.each(['ERR_FAILED', 'ERR_CONNECTION_TIMED_OUT'])(
    'recovers the current peer after %s without a certificate event',
    async (code) => {
        load.mockResolvedValueOnce('A')
            .mockRejectedValueOnce(Object.assign(new Error(code), { code }))
            .mockResolvedValueOnce('B');
        expect((await inspectCertificate(host))?.fingerprint).toBe('A');
        expect((await inspectCertificate(host))?.fingerprint).toBe('B');
        expect(load).toHaveBeenCalledTimes(3);
    },
);

it('stops after one retry and never substitutes an earlier certificate', async () => {
    load.mockResolvedValueOnce('A').mockRejectedValue(
        Object.assign(new Error('Navigation failed'), { code: 'ERR_FAILED' }),
    );
    expect((await inspectCertificate(host))?.fingerprint).toBe('A');
    expect(await inspectCertificate(host)).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(3);
    expect(views.every((view) => view.closed)).toBe(true);
});

it('does not retry or retain a cancelled probe', async () => {
    const controller = new AbortController();
    load.mockRejectedValueOnce(
        Object.assign(new Error('Navigation failed'), { code: 'ERR_FAILED' }),
    );
    const probe = inspectCertificate(host, controller.signal);
    controller.abort();
    expect(await probe).toBeUndefined();
    expect(load).toHaveBeenCalledOnce();
    expect(views[0].closed).toBe(true);
});

it('keeps simultaneous probes independent and retains at most one idle view', async () => {
    const pending = Promise.withResolvers<string>();
    load.mockReturnValueOnce(pending.promise).mockResolvedValueOnce('B');
    const first = inspectCertificate(host);
    const second = await inspectCertificate('mail.example.test:8444');
    expect(second).toMatchObject({ host: 'mail.example.test:8444', fingerprint: 'B' });
    pending.resolve('A');
    expect(await first).toMatchObject({ host, fingerprint: 'A' });
    expect(views).toHaveLength(2);
    expect(views.filter((view) => !view.closed)).toHaveLength(1);
    vi.advanceTimersByTime(2000);
    expect(views.every((view) => view.closed)).toBe(true);
});

it('recovers after two consecutive connection timeouts within the same deadline', async () => {
    const timeout = Object.assign(new Error('Connection timed out'), {
        code: 'ERR_CONNECTION_TIMED_OUT',
    });
    load.mockRejectedValueOnce(timeout).mockRejectedValueOnce(timeout).mockResolvedValueOnce('B');
    expect((await inspectCertificate(host))?.fingerprint).toBe('B');
    expect(load).toHaveBeenCalledTimes(3);
});

it('bounds connection retries when the endpoint stays unreachable', async () => {
    load.mockRejectedValue(
        Object.assign(new Error('Connection timed out'), {
            code: 'ERR_CONNECTION_TIMED_OUT',
        }),
    );
    expect(await inspectCertificate(host)).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(3);
    expect(views.every((view) => view.closed)).toBe(true);
});

it('uses a single deadline even if it expires during a retry', async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    const failure = Object.assign(new Error('Connection timed out'), {
        code: 'ERR_CONNECTION_TIMED_OUT',
    });
    try {
        load.mockRejectedValueOnce(failure).mockImplementationOnce(async () => {
            deadline.abort();
            throw failure;
        });
        expect(await inspectCertificate(host)).toBeUndefined();
        expect(timeout).toHaveBeenCalledExactlyOnceWith(10_000);
        expect(load).toHaveBeenCalledTimes(2);
        expect(views.every((view) => view.closed)).toBe(true);
    } finally {
        timeout.mockRestore();
    }
});
