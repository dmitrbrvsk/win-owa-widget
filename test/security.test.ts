import { describe, expect, it } from 'vitest';

import { htmlToText } from '../src/main/owa/parse';
import { redirectRefusal } from '../src/main/owa/redirect';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { detectMeetingUrl, detectPlatform } from '../src/shared/meeting-url';
import { IPC } from '../src/shared/types';
import {
    isFingerprint,
    parseRsvpAction,
    sanitizeSettings,
    sanitizeUpdate,
} from '../src/shared/validate';

import { FP } from './securityFixtures';

describe('redirects', () => {
    it('allows the same host over https', () => {
        expect(
            redirectRefusal('https://mail.corp.ru/owa/auth/logon.aspx', 'mail.corp.ru'),
        ).toBeNull();
        expect(redirectRefusal('https://MAIL.corp.ru/owa/', 'mail.corp.ru')).toBeNull();
    });
    it('refuses another host, http and junk', () => {
        expect(redirectRefusal('https://evil.example/owa', 'mail.corp.ru')).toMatch(
            /evil\.example/,
        );
        expect(redirectRefusal('http://mail.corp.ru/owa', 'mail.corp.ru')).toMatch(/http/);
        expect(
            redirectRefusal('https://mail.corp.ru.evil.example/', 'mail.corp.ru'),
        ).not.toBeNull();
        expect(redirectRefusal('not a url', 'mail.corp.ru')).not.toBeNull();
    });
});

describe('settings from the renderer', () => {
    it('clamps numbers that could hammer the server', () => {
        const s = sanitizeSettings(
            { syncIntervalMinutes: NaN, reminderMinutes: 9999 },
            DEFAULT_SETTINGS,
        );
        expect(s.syncIntervalMinutes).toBe(DEFAULT_SETTINGS.syncIntervalMinutes);
        expect(s.reminderMinutes).toBe(60);
        expect(
            sanitizeSettings({ syncIntervalMinutes: 0 }, DEFAULT_SETTINGS).syncIntervalMinutes,
        ).toBe(1);
        expect(
            sanitizeSettings({ syncIntervalMinutes: -5 }, DEFAULT_SETTINGS).syncIntervalMinutes,
        ).toBe(1);
    });
    it('drops unknown keys, wrong types and bad enums', () => {
        const s = sanitizeSettings(
            {
                theme: 'neon',
                language: 5,
                evil: 1,
                account: { serverUrl: 42, useWindowsAuth: 'yes' },
            },
            DEFAULT_SETTINGS,
        ) as unknown as Record<string, unknown>;
        expect(s.theme).toBe(DEFAULT_SETTINGS.theme);
        expect(s.language).toBe(DEFAULT_SETTINGS.language);
        expect('evil' in s).toBe(false);
        expect((s.account as { serverUrl: string }).serverUrl).toBe('');
    });
    it('never lets the renderer decide hasPassword', () => {
        const s = sanitizeSettings({ account: { hasPassword: true } }, DEFAULT_SETTINGS);
        expect(s.account.hasPassword).toBe(false);
    });
    it('accepts only well-formed fingerprints', () => {
        expect(isFingerprint(FP)).toBe(true);
        expect(isFingerprint('sha256/short')).toBe(false);
        expect(isFingerprint('"><script>')).toBe(false);
        expect(
            sanitizeSettings({ account: { trustedCertFingerprint: 'x' } }, DEFAULT_SETTINGS).account
                .trustedCertFingerprint,
        ).toBeUndefined();
    });
    it('caps the password length', () => {
        expect(
            sanitizeUpdate({ settings: {}, password: 'x'.repeat(5000) }, DEFAULT_SETTINGS).password,
        ).toHaveLength(1024);
    });
});

describe('IPC arguments', () => {
    it('rejects unknown RSVP actions', () => {
        expect(parseRsvpAction('accept')).toBe('accept');
        expect(() => parseRsvpAction('delete')).toThrow();
    });
    it('gives a window no way to draw the tray icon: the main process draws it itself', () => {
        expect(Object.values(IPC)).not.toContain('owa:setTrayStatus');
    });
    it('does not credit a platform to a link that only mentions it', () => {
        expect(detectPlatform('https://evil.example/?next=https://a.zoom.us/j/123')).toBe(
            'generic',
        );
        expect(detectPlatform('https://a.zoom.us/j/123')).toBe('zoom');
        expect(detectPlatform('https://teams.microsoft.com/l/meetup-join/abc')).toBe('teams');
    });
    it('does not take zoom.us as a suffix of another domain', () => {
        expect(detectMeetingUrl('https://a.zoom.us.evil.example/j/1')).toBeNull();
    });
});

describe('hostile input stays fast', () => {
    const time = (fn: () => unknown) => {
        const t = Date.now();
        fn();
        return Date.now() - t;
    };
    it('htmlToText on unclosed tags', () => {
        expect(time(() => htmlToText('<script'.repeat(60_000)))).toBeLessThan(500);
        expect(time(() => htmlToText('<head><a href="https://x.y">'.repeat(15_000)))).toBeLessThan(
            1000,
        );
        expect(time(() => htmlToText('<'.repeat(400_000)))).toBeLessThan(500);
    });
    it('htmlToText still reads normal mail', () => {
        expect(
            htmlToText(
                '<style>p{}</style><p>Hi <a href="https://a.b/c">link</a></p><script>x()</script>',
            ),
        ).toBe('Hi link (https://a.b/c)');
    });
    it('meeting link scan on a huge blob', () => {
        expect(time(() => detectMeetingUrl('<'.repeat(1_000_000)))).toBeLessThan(300);
        expect(
            time(() =>
                detectMeetingUrl(
                    `https://teams.microsoft.com/l/meetup-join/${'.'.repeat(500_000)}x`,
                ),
            ),
        ).toBeLessThan(300);
    });
});

describe('working hours setting', () => {
    it('keeps start before end and within the day', async () => {
        const ok = sanitizeSettings({ workdayStartHour: 9, workdayEndHour: 18 }, DEFAULT_SETTINGS);
        expect([ok.workdayStartHour, ok.workdayEndHour]).toEqual([9, 18]);
        const bad = sanitizeSettings({ workdayStartHour: 20, workdayEndHour: 8 }, DEFAULT_SETTINGS);
        expect([bad.workdayStartHour, bad.workdayEndHour]).toEqual([
            DEFAULT_SETTINGS.workdayStartHour,
            DEFAULT_SETTINGS.workdayEndHour,
        ]);
        expect(
            sanitizeSettings({ workdayStartHour: -3, workdayEndHour: 99 }, DEFAULT_SETTINGS)
                .workdayEndHour,
        ).toBe(24);
    });
});

describe('which meetings count as the person’s own', () => {
    it('only the ones they answered yes to or run', async () => {
        const { isEngaged } = await import('../src/shared/events');
        const e = (responseType: string) => ({ responseType }) as never;
        expect(isEngaged(e('accepted'))).toBe(true);
        expect(isEngaged(e('tentative'))).toBe(true);
        expect(isEngaged(e('organizer'))).toBe(true);
        expect(isEngaged(e('notResponded'))).toBe(false);
        expect(isEngaged(e('declined'))).toBe(false);
    });
});

describe('the event cache file', () => {
    it('is rebuilt field by field; junk gives an empty list', async () => {
        const { sanitizeEvents } = await import('../src/shared/validate');
        expect(sanitizeEvents(null)).toEqual([]);
        expect(sanitizeEvents({ events: [] })).toEqual([]);
        expect(sanitizeEvents([1, 'x', null, { id: 5 }])).toEqual([]);
        const ok = {
            id: 'a',
            title: 'T‮',
            start: '2026-10-07T07:00:00.000Z',
            end: '2026-10-07T08:00:00.000Z',
            // eslint-disable-next-line no-script-url -- The script URL is intentional rejected input for a security regression test.
            joinUrl: 'javascript:alert(1)',
            platform: 'zoom',
            responseType: 'owner',
            evil: 1,
        };
        const [e] = sanitizeEvents([ok]);
        expect(e.title).toBe('T');
        expect(e.joinUrl).toBeUndefined();
        expect(e.platform).toBe('generic');
        expect(e.responseType).toBe('notResponded');
        expect('evil' in e).toBe(false);
        expect(sanitizeEvents([{ ...ok, start: 'soon' }])).toEqual([]);
    });
});

describe('the log and dialogs cannot be forged by foreign text', () => {
    it('keeps one entry on one line', async () => {
        const { logLine, oneLine } = await import('../src/shared/text');
        expect(logLine('a\nINFO fake entry\r\nb')).not.toMatch(/[\r\n]/);
        expect(oneLine('CN=Evil\n\nОтпечаток: sha256/forged‮', 200)).toBe(
            'CN=Evil Отпечаток: sha256/forged',
        );
        expect(oneLine('x'.repeat(1000), 50)).toHaveLength(50);
    });
});
