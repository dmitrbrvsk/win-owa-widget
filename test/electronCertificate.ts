import { app, webContents } from 'electron';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import nodePath from 'node:path';

import { CalendarAccounts } from '../src/main/calendar-accounts';
import { type CalendarService } from '../src/main/calendar-service';
import { confirmCertificateTrust } from '../src/main/certificate-consent';
import { inspectCertificate } from '../src/main/owa/certificate-probe';

function credentials(name: string) {
    return {
        cert: readFileSync(nodePath.join(__dirname, `${name}.cert.pem`)),
        key: readFileSync(nodePath.join(__dirname, `${name}.key.pem`)),
    };
}

async function endpoint() {
    let requests = 0;
    const server = createServer(credentials('localhost'), (_request, response) => {
        requests += 1;
        // The TLS handshake completed. No authentication or calendar data is needed.
        response.writeHead(200, { 'Content-Type': 'text/plain' });
        response.end('test');
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    return { host: `127.0.0.1:${address.port}`, requests: () => requests, server };
}

async function approve(calendar: CalendarService) {
    const cert = calendar.pendingCertificate();
    assert(cert);
    assert.equal(cert.host, calendar.settings.account.serverUrl);
    const approval = await confirmCertificateTrust(calendar, cert.fingerprint, async (options) => {
        assert(options.message.includes(cert.host));
        assert(options.detail?.includes(cert.fingerprint));
        return 1;
    });
    assert(approval);
    await calendar.trustCertificate(approval);
    await calendar.syncNow();
}

async function checkRepeatedRejections(calendar: CalendarService) {
    const original = calendar.pendingCertificate();
    assert(original);
    const before = new Set(webContents.getAllWebContents());
    let sessions = 0;
    let views = 0;
    const countSession = () => {
        sessions += 1;
    };
    const countView = () => {
        views += 1;
    };
    app.on('session-created', countSession);
    app.on('web-contents-created', countView);
    try {
        for (let i = 0; i < 12; i++) {
            // eslint-disable-next-line no-await-in-loop -- Concurrent syncs coalesce into one request.
            await calendar.syncNow('auto');
            assert.deepEqual(calendar.sync.untrustedCert, original);
        }
        assert(sessions <= 1, `Repeated TLS failures created ${sessions} sessions`);
        // Counting only live views misses the native memory cost of creating a view per error.
        assert(views <= 2, `Repeated TLS failures created ${views} views`);
        const remaining = webContents.getAllWebContents().filter((view) => !before.has(view));
        assert(remaining.length <= 1);
        if (remaining.length)
            await once(remaining[0], 'destroyed', { signal: AbortSignal.timeout(5000) });
        assert.equal(webContents.getAllWebContents().length, before.size);
    } finally {
        app.off('session-created', countSession);
        app.off('web-contents-created', countView);
    }
}

async function checkParallelProbes(first: string, second: Awaited<ReturnType<typeof endpoint>>) {
    const before = webContents.getAllWebContents().length;
    second.server.setSecureContext(credentials('alternate'));
    try {
        const [a, b] = await Promise.all([
            inspectCertificate(first),
            inspectCertificate(second.host),
        ]);
        assert(a && b);
        assert.equal(a.host, first);
        assert.equal(b.host, second.host);
        assert.notEqual(a.fingerprint, b.fingerprint);
        const controller = new AbortController();
        const cancelled = inspectCertificate(second.host, controller.signal);
        controller.abort();
        assert.equal(await cancelled, undefined);
        assert.equal(webContents.getAllWebContents().length, before);
        assert.equal(second.requests(), 0);
    } finally {
        second.server.setSecureContext(credentials('localhost'));
    }
}

async function checkRotation(calendar: CalendarService, server: Server) {
    const original = calendar.sync.untrustedCert;
    assert(original);
    await assert.rejects(
        confirmCertificateTrust(calendar, original.fingerprint, async () => {
            server.setSecureContext(credentials('alternate'));
            return 1;
        }),
        /Сертификат изменился/,
    );
    assert.equal(calendar.settings.account.trustedCertFingerprint, undefined);
    await calendar.syncNow();
    const other = calendar.sync.untrustedCert;
    assert(other);
    assert.notEqual(other.fingerprint, original.fingerprint);
    server.setSecureContext(credentials('localhost'));
    await calendar.syncNow();
    assert.equal(
        calendar.sync.untrustedCert?.fingerprint,
        original.fingerprint,
        'A → B → A must show A',
    );
    assert.equal(calendar.pendingCertificate()?.fingerprint, original.fingerprint);
}

async function checkLongAddress(registry: CalendarAccounts) {
    const { host, server, requests } = await endpoint();
    try {
        const name = [56, 56, 56, 51].map((n) => 'я'.repeat(n)).join('.');
        const serverUrl = `${name}.test:${new URL(`https://${host}`).port}`;
        const origin = new URL(`https://${serverUrl}`).host;
        assert(origin.length > 255);
        const id = registry.add({ serverUrl, username: '', label: 'IDN' });
        const calendar = registry.calendar(id);
        await calendar.syncNow();
        assert.equal(calendar.sync.untrustedCert?.host, origin);
        assert.equal(
            (await calendar.testConnection({ settings: calendar.settings })).untrustedCert?.host,
            origin,
        );
        await approve(calendar);
        assert.equal(calendar.settings.account.trustedCertHost, origin);
        assert(requests() > 0);
        const reloaded = new CalendarAccounts();
        assert.equal(reloaded.calendar(id).settings.account.trustedCertHost, origin);
        reloaded.stop();
    } finally {
        server.close();
    }
}

async function check() {
    const first = await endpoint();
    const second = await endpoint();
    const registry = new CalendarAccounts();
    try {
        const id = registry.add({ serverUrl: first.host, username: '', label: 'TLS' });
        const calendar = registry.calendar(id);
        const probe = () => calendar.testConnection({ settings: calendar.settings });
        await calendar.syncNow();
        assert.equal(calendar.sync.errorKind, 'certificate');
        await checkRepeatedRejections(calendar);
        await checkParallelProbes(first.host, second);
        await checkRotation(calendar, first.server);
        const original = calendar.pendingCertificate();
        assert(original);
        assert.deepEqual((await probe()).untrustedCert, original);
        assert.deepEqual(
            (await probe()).untrustedCert,
            original,
            'A repeated probe lost the trust action',
        );
        await calendar.clearCache();
        await calendar.syncNow();
        assert.deepEqual(
            calendar.sync.untrustedCert,
            original,
            'Clearing the cache lost the certificate',
        );
        assert.equal(first.requests(), 0);

        await approve(calendar);
        const synced = first.requests();
        assert(synced > 0, 'The previous TLS rejection survived approval');
        await probe();
        const trusted = first.requests();
        assert(trusted > synced, 'The probe still uses the previous rejection');

        calendar.forgetCertificate();
        await calendar.syncNow();
        assert.equal(calendar.sync.errorKind, 'certificate');
        assert.equal((await probe()).untrustedCert?.host, first.host);
        assert.equal(first.requests(), trusted, 'The forgotten certificate was accepted');

        await approve(calendar);
        assert(first.requests() > trusted);
        await calendar.applySettings({
            settings: {
                ...calendar.settings,
                account: { ...calendar.settings.account, serverUrl: second.host },
            },
        });
        await calendar.syncNow();
        assert.equal(calendar.pendingCertificate()?.host, second.host);
        assert.equal((await probe()).untrustedCert?.host, second.host);
        assert.equal(second.requests(), 0, 'A different port inherited trust');
        await checkLongAddress(registry);
    } finally {
        registry.stop();
        first.server.close();
        second.server.close();
    }
}

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.test 127.0.0.1');
app.commandLine.appendSwitch('no-proxy-server');
void app
    .whenReady()
    .then(check)
    .then(
        () => app.exit(0),
        (error: unknown) => {
            process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
            app.exit(1);
        },
    );
