import { expect, it } from 'vitest';

import { standaloneAdapter } from '../src/main/mcp/controller-adapter';
import { strokePath } from '../src/main/tray-canvas';
import { textCover } from '../src/main/tray-glyphs';
import { accountDraft } from '../src/shared/accounts';
import { slotCount } from '../src/shared/availability-slots';
import { initialDiagnostics, supportReport } from '../src/shared/diagnostics';
import { detectMeetingUrl } from '../src/shared/meeting-url';
import { parseClipboardText, sanitizeEvents } from '../src/shared/validate';

const account = { serverUrl: 'work.example.org', label: 'Work', username: '' };
it.each([
    null,
    [],
    { ...account, label: 'a\nb' },
    { ...account, color: 'blue' },
    { ...account, serverUrl: 42 },
    { ...account, username: 42 },
    { ...account, username: 'user' },
    { ...account, password: 'abc' },
    { ...account, password: 123 },
])('rejects invalid account draft %#', (input) => {
    // Arrange
    const parse = () => accountDraft(input);

    // Act & Assert
    expect(parse).toThrow();
});

it('normalizes a chosen color and an explicit username', () => {
    // Arrange
    const input = { ...account, username: '  login ', password: 'test', color: '#AB12CD' };

    // Act
    const result = accountDraft(input);

    // Assert
    expect(result).toMatchObject({
        color: '#ab12cd',
        settings: { username: 'login', useWindowsAuth: false },
    });
});

it('discards non-text categories and truncates cached category names', () => {
    // Arrange
    const event = {
        id: 'one',
        title: 'Meeting',
        start: '2027-01-11T09:00:00Z',
        end: '2027-01-11T09:30:00Z',
        categories: [42, null, 'Work', 'A'.repeat(150)],
        joinUrl: 'https://example.org/room',
        platform: 'unsupported',
    };

    // Act
    const restored = sanitizeEvents([event]);

    // Assert
    expect(restored).toMatchObject([
        { categories: ['Work', 'A'.repeat(100)], platform: 'generic' },
    ]);
});

it('uses safe defaults for unsupported report metadata', () => {
    // Arrange
    const diagnostic = { ...initialDiagnostics(), checkedAt: 'invalid' };

    // Act
    const report = supportReport(
        'internal build',
        'custom',
        'unlisted',
        false,
        { phase: 'ok' },
        diagnostic,
    );

    // Assert
    expect(report).toMatchObject({ version: 'unknown', platform: 'unknown', arch: 'unknown' });
    expect(Date.parse(report.connection!.checkedAt)).toBeGreaterThan(0);
});

it('rejects a non-string clipboard request', () => {
    // Arrange
    const input = { text: 'Meeting' };

    // Act & Assert
    expect(() => parseClipboardText(input)).toThrow(TypeError);
});

it('returns no slots if the start time could not be parsed', () => {
    // Arrange
    const invalid = Date.parse('unknown');

    // Act
    const result = slotCount(invalid, Date.now());

    // Assert
    expect(result).toBe(0);
});

it('excludes leading punctuation from a bare KTalk host', () => {
    // Arrange
    const text = 'Meeting: ...--team.ktalk.ru/room';

    // Act
    const result = detectMeetingUrl(text);

    // Assert
    expect(result).toMatchObject({ platform: 'ktalk', url: 'https://team.ktalk.ru/room' });
});

it('keeps a zero length segment round and omits unavailable glyphs', () => {
    // Arrange
    const points = [
        [4, 4],
        [4, 4],
    ] as const;

    // Act
    const contains = strokePath(points, 2);
    const unsupported = textCover('💡', [4, 4], 10, 1, 16);

    // Assert
    expect(contains(4, 4)).toBe(true);
    expect(contains(6, 4)).toBe(false);
    expect(unsupported).toBeUndefined();
});

it('reports an invalid standalone adapter path as unavailable', () => {
    // Arrange
    const cliPath = 'adapter/invalid\0path';

    // Act
    const result = standaloneAdapter({ standalone: true, cliPath });

    // Assert
    expect(result).toEqual({ directory: 'adapter', installed: false });
});
