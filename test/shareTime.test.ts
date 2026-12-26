import { expect, it } from 'vitest';

import { shareRequest, shareTime } from '../src/shared/share-time';

it('shares only consecutive future free slots, without metadata', () => {
    const now = new Date(2026, 11, 15, 9, 10);
    const settings = {
        minutes: 60,
        workdayStartHour: 9,
        workdayEndHour: 14,
        showWeekends: false,
        zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
        ru: true,
    };
    const input = {
        ...shareRequest(now, 1),
        slotMinutes: 30,
        people: [],
        self: { email: 'secret', digits: `${'0'.repeat(18)}0001040024` },
    };
    const text = shareTime(input, settings, now);
    expect(text).toContain('09:30–10:30');
    expect(text).toContain('12:00–13:00');
    expect(text).not.toContain('secret');
    expect(text).not.toContain('11:00');
    expect(shareTime({ ...input, self: undefined }, settings, now)).toBe('');
    expect(shareTime(input, { ...settings, minutes: 90 }, now)).toBe('');
});
