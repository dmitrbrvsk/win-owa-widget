import { app } from 'electron';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import nodePath from 'node:path';

import { CalendarAccounts } from '../src/main/calendarAccounts';
import { type CalendarService } from '../src/main/calendarService';

async function endpoint() {
    let requests = 0;
    const server = createServer(
        {
            cert: readFileSync(nodePath.join(__dirname, 'cert.pem')),
            key: readFileSync(nodePath.join(__dirname, 'key.pem')),
        },
        (_request, response) => {
            requests += 1;
            // The TLS handshake completed. No authentication or calendar data is needed.
            response.writeHead(200, { 'Content-Type': 'text/plain' });
            response.end('test');
        },
    );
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
    await calendar.trustCertificate({ ...cert, accountRevision: calendar.accountRevision });
    await calendar.syncNow();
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
        assert.equal((await probe()).untrustedCert?.host, first.host);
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
    } finally {
        registry.stop();
        first.server.close();
        second.server.close();
    }
}

app.disableHardwareAcceleration();
void app
    .whenReady()
    .then(check)
    .then(
        () => app.exit(0),
        (error: unknown) => {
            process.stderr.write(`${String(error)}\n`);
            app.exit(1);
        },
    );
