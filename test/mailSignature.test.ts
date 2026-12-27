import { expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { sanitizeSettings } from '../src/shared/validate-settings';

const stored = (mailSignature: unknown) =>
    sanitizeSettings({ ...DEFAULT_SETTINGS, mailSignature }, DEFAULT_SETTINGS).mailSignature;

it('keeps a signature of several lines, at most 1000 characters', () => {
    expect(stored('Анна\r\nОтдел')).toBe('Анна\nОтдел');
    expect(stored('x'.repeat(2000))).toHaveLength(1000);
});

it('takes no signature a letter could not be sent with', () => {
    expect(stored('Anna\u202E')).toBe('');
    expect(stored(5)).toBe('');
});
