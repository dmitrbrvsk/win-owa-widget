import { describe, expect, it } from 'vitest';

import { redirectRefusal } from '../src/main/owa/redirect';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { sanitizeSettings } from '../src/shared/validate';

import { FP } from './securityFixtures';

describe('server address', () => {
    it('takes a host, a URL with a path, and ignores case', async () => {
        const { parseBaseUrl } = await import('../src/main/owa/server-url');
        expect(parseBaseUrl('mail.company.ru')).toBe('https://mail.company.ru');
        expect(parseBaseUrl('https://mail.company.ru/owa/#path')).toBe('https://mail.company.ru');
        expect(parseBaseUrl('  Mail.Company.ru:8443 ')).toBe('https://mail.company.ru:8443');
    });
    it('refuses an e-mail address: the host after @ would be the public web site', async () => {
        const { parseBaseUrl } = await import('../src/main/owa/server-url');
        const { checkServerUrl } = await import('../src/shared/server-url');
        expect(() => parseBaseUrl('ivanov@company.ru')).toThrow(/адрес почты/);
        // secretlint-disable-next-line @secretlint/secretlint-rule-basicauth
        expect(() => parseBaseUrl('https://user:pass@mail.company.ru')).toThrow(/адрес почты/);
        expect(checkServerUrl('ivanov@company.ru')).toEqual({ ok: false, problem: 'email' });
    });
    it('keeps the entire port after IDN conversion, even past 255 characters', async () => {
        const { serverKey } = await import('../src/shared/server-url');
        const { readStoredPin } = await import('../src/shared/validate');
        const idn = [56, 56, 56, 51].map((n) => 'я'.repeat(n)).join('.');
        const serverUrl = serverKey(`${idn}.test:33535`);
        expect(serverUrl.length).toBeGreaterThan(255);
        const account = { serverUrl, trustedCertHost: serverUrl, trustedCertFingerprint: FP };
        expect(sanitizeSettings({ account }, DEFAULT_SETTINGS).account.serverUrl).toBe(serverUrl);
        expect(readStoredPin({ account })).toEqual({
            trustedCertHost: serverUrl,
            trustedCertFingerprint: FP,
        });
    });
    it('refuses an oversized hostname instead of turning its prefix into another server', async () => {
        const { serverKey } = await import('../src/shared/server-url');
        const label = 'a'.repeat(63);
        const serverUrl = `${label}.${label}.${label}.${label}.test:8443`;
        const clean = sanitizeSettings({ account: { serverUrl } }, DEFAULT_SETTINGS);
        expect(serverKey(clean.account.serverUrl)).toBe('');
        expect(serverKey(serverUrl)).toBe('');
    });
    it('refuses http and bare words', async () => {
        const { parseBaseUrl } = await import('../src/main/owa/server-url');
        const { checkServerUrl } = await import('../src/shared/server-url');
        expect(() => parseBaseUrl('http://mail.company.ru')).toThrow(/https/);
        expect(() => parseBaseUrl('mail')).toThrow(/полное имя/);
        expect(() => parseBaseUrl('')).toThrow();
        expect(checkServerUrl('mail')).toEqual({ ok: false, problem: 'bare', detail: 'mail' });
        expect(checkServerUrl('')).toEqual({ ok: false, problem: 'empty' });
    });
});

describe('canary from the server', () => {
    it('accepts a token and rejects anything that could inject a header', async () => {
        const { validCanary } = await import('../src/main/owa/parse');
        expect(validCanary('abc123-_.~+/=%')).toBe('abc123-_.~+/=%');
        expect(validCanary('abc\r\nX-Injected: 1')).toBeUndefined();
        expect(validCanary('with space')).toBeUndefined();
        expect(validCanary('x'.repeat(600))).toBeUndefined();
        expect(validCanary(undefined)).toBeUndefined();
    });
});

describe('certificate wording', () => {
    it('explains the common Chromium errors', async () => {
        const { certReason } = await import('../src/main/owa/errors');
        expect(certReason('net::ERR_CERT_AUTHORITY_INVALID', -202)).toMatch(/не доверяет/);
        expect(certReason('net::ERR_CERT_COMMON_NAME_INVALID', -200)).toMatch(/другого имени/);
        expect(certReason('net::ERR_CERT_DATE_INVALID', -201)).toMatch(/просрочен/);
        expect(certReason('', -999)).toMatch(/-999/);
    });
});

describe('certificate pin on disk', () => {
    it('is read back only when well-formed and bound to a host and port', async () => {
        const { readStoredPin } = await import('../src/shared/validate');
        expect(
            readStoredPin({
                account: { trustedCertFingerprint: FP, trustedCertHost: 'Mail.Corp.ru' },
            }),
        ).toEqual({ trustedCertFingerprint: FP, trustedCertHost: 'mail.corp.ru' });
        expect(
            readStoredPin({
                account: { trustedCertFingerprint: FP, trustedCertHost: 'Mail.Corp.ru:8443' },
            }),
        ).toEqual({ trustedCertFingerprint: FP, trustedCertHost: 'mail.corp.ru:8443' });
        expect(readStoredPin({ account: { trustedCertFingerprint: FP } })).toEqual({});
        expect(
            readStoredPin({ account: { trustedCertFingerprint: 'bad', trustedCertHost: 'x' } }),
        ).toEqual({});
    });
    it('does not transfer a pin to the same host on another port', async () => {
        const { trustedFingerprintFor } = await import('../src/main/calendar-connection');
        const account = {
            serverUrl: 'mail.corp.ru:8443',
            useWindowsAuth: true,
            username: '',
            hasPassword: false,
            trustedCertFingerprint: FP,
            trustedCertHost: 'mail.corp.ru:8443',
        };
        expect(trustedFingerprintFor(account, 'mail.corp.ru:8443')).toBe(FP);
        expect(trustedFingerprintFor(account, 'mail.corp.ru')).toBeUndefined();
        expect(trustedFingerprintFor(account, 'mail.corp.ru:9443')).toBeUndefined();
        expect(
            trustedFingerprintFor(
                { ...account, trustedCertHost: 'mail.corp.ru' },
                'mail.corp.ru:8443',
            ),
        ).toBeUndefined();
    });
});

describe('where the password may be posted', () => {
    const BASE = 'https://mail.corp.ru';
    const PAGE = `${BASE}/owa/auth/logon.aspx`;
    it("accepts OWA's own form", async () => {
        const { owaLoginForm } = await import('../src/main/owa/parse');
        const html =
            '<form action="/owa/auth.owa" method="POST"><input type="hidden" name="destination" value="https://mail.corp.ru/owa/"><input name="username"><input type="password" name="password"></form>';
        expect(owaLoginForm(html, PAGE, BASE)?.action).toBe(`${BASE}/owa/auth.owa`);
    });
    it('refuses a 404 page with a search form, a portal form and a form on another host', async () => {
        const { owaLoginForm } = await import('../src/main/owa/parse');
        expect(
            owaLoginForm(
                '<h1>Not found</h1><form action="/search"><input name="q"></form>',
                PAGE,
                BASE,
            ),
        ).toBeNull();
        expect(
            owaLoginForm(
                '<form action="/my.policy" method="POST"><input type="password" name="password"></form>',
                PAGE,
                BASE,
            ),
        ).toBeNull();
        expect(
            owaLoginForm(
                '<form action="https://sso.corp.ru/owa/auth.owa"><input type="password" name="password"></form>',
                PAGE,
                BASE,
            ),
        ).toBeNull();
        expect(owaLoginForm('<h1>Not found</h1>', PAGE, BASE)).toBeNull();
    });
});

describe('the password goes only where it was meant to', () => {
    it('a login form must be https, on this host and port, and post to auth.owa', async () => {
        const { owaLoginForm } = await import('../src/main/owa/parse');
        const base = 'https://owa.bank.ru';
        const page = `${base}/owa/auth/logon.aspx`;
        const form = (action: string) =>
            `<form action="${action}"><input type="password" name="password"></form>`;
        expect(owaLoginForm(form('/owa/auth.owa'), page, base)?.action).toBe(
            `${base}/owa/auth.owa`,
        );
        expect(owaLoginForm(form('http://owa.bank.ru/owa/auth.owa'), page, base)).toBeNull(); // cleartext on the same host
        expect(owaLoginForm(form('https://owa.bank.ru:8443/owa/auth.owa'), page, base)).toBeNull(); // another port
        expect(owaLoginForm(form('https://evil.example/owa/auth.owa'), page, base)).toBeNull();
        expect(owaLoginForm(form('/login'), page, base)).toBeNull();
        expect(owaLoginForm(form('//evil.example/owa/auth.owa'), page, base)).toBeNull();
    });

    it('the first request and every redirect stay on the configured https origin', async () => {
        const { requestRefusal } = await import('../src/main/owa/redirect');
        expect(requestRefusal('https://owa.bank.ru/owa/', 'owa.bank.ru')).toBeNull();
        expect(requestRefusal('http://owa.bank.ru/owa/auth.owa', 'owa.bank.ru')).not.toBeNull();
        expect(requestRefusal('https://owa.bank.ru:8443/x', 'owa.bank.ru')).not.toBeNull();
        expect(requestRefusal('https://owa.bank.ru:8443/x', 'owa.bank.ru:8443')).toBeNull();
        expect(redirectRefusal('https://owa.bank.ru:8443/x', 'owa.bank.ru')).not.toBeNull(); // another port is another service
        expect(redirectRefusal('https://owa.bank.ru/x', 'owa.bank.ru:8443')).not.toBeNull();
    });

    it('the saved password is released only for the server it was typed for', async () => {
        const { openSecret, sealSecret } = await import('../src/shared/secret');
        const sealed = sealSecret('s3cret', 'OWA.bank.ru');
        expect(openSecret(sealed, 'owa.bank.ru')).toEqual({ kind: 'ok', password: 's3cret' });
        expect(openSecret(sealed, 'evil.example')).toEqual({ kind: 'other-server' });
        expect(openSecret(sealed, '')).toEqual({ kind: 'other-server' });
        expect(openSecret(sealed, 'owa.bank.ru:8443')).toEqual({ kind: 'other-server' });
    });
    it('a password saved by an older version is recognized so it can be bound once', async () => {
        const { openSecret } = await import('../src/shared/secret');
        expect(openSecret('hunter2', 'owa.bank.ru')).toEqual({
            kind: 'legacy',
            password: 'hunter2',
        });
        expect(openSecret('{"a":1}', 'owa.bank.ru')).toEqual({
            kind: 'legacy',
            password: '{"a":1}',
        });
    });
    it('server identity is host plus port, lower case', async () => {
        const { serverKey } = await import('../src/shared/server-url');
        expect(serverKey('OWA.Bank.ru')).toBe('owa.bank.ru');
        expect(serverKey('https://owa.bank.ru:8443/owa')).toBe('owa.bank.ru:8443');
        expect(serverKey('https://owa.bank.ru:443/owa')).toBe('owa.bank.ru');
        expect(serverKey('user@bank.ru')).toBe('');
        expect(serverKey('')).toBe('');
    });
});
