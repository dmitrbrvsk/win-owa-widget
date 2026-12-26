import { expect, it } from 'vitest';

import { CalendarSessions } from '../src/main/calendar-connection';

const account = {
    serverUrl: 'mail.example.test',
    useWindowsAuth: true,
    username: '',
    hasPassword: false,
};
const pinned = {
    ...account,
    trustedCertHost: account.serverUrl,
    trustedCertFingerprint: `sha256/${'A'.repeat(43)}=`,
};

it('reuses ordinary connections without sharing the sync and diagnostic partitions', () => {
    const sessions = new CalendarSessions('owa-test');
    const sync = sessions.options(account, account.serverUrl, 'sync');
    const probe = sessions.options(account, account.serverUrl, 'test');
    expect(probe.partition).not.toBe(sync.partition);
    expect(sessions.options(account, 'https://MAIL.example.test:443', 'sync')).toEqual(sync);
    expect(sessions.options(account, account.serverUrl, 'test')).toEqual(probe);
});

it.each(['sync', 'test'] as const)(
    'isolates cached %s verdicts across policy changes',
    (purpose) => {
        const sessions = new CalendarSessions('owa-test');
        const origin = account.serverUrl;
        const untrusted = sessions.options(account, origin, purpose);
        const trusted = sessions.options(pinned, origin, purpose);
        const changed = sessions.options(
            { ...pinned, trustedCertFingerprint: `sha256/${'B'.repeat(43)}=` },
            origin,
            purpose,
        );
        const revoked = sessions.options(account, origin, purpose);
        const otherPort = sessions.options(account, `${origin}:8443`, purpose);
        const returned = sessions.options(account, origin, purpose);
        const partitions = [untrusted, trusted, changed, revoked, otherPort, returned].map(
            (item) => item.partition,
        );
        expect(new Set(partitions).size).toBe(partitions.length);
    },
);
