import { expect, it } from 'vitest';

import { reminderBounds } from '../src/main/reminder-bounds';
import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { POSITIONS } from '../src/shared/reminder-options';
import { sanitizeSettings } from '../src/shared/validate-settings';

const area = { x: -1200, y: -30, width: 1200, height: 800 };

it.each(POSITIONS)('anchors %s in the work area after measuring the content', (position) => {
    const settings = sanitizeSettings({ reminderPosition: position }, DEFAULT_SETTINGS);
    expect(settings.reminderPosition).toBe(position);
    const before = reminderBounds(area, 200, position);
    const after = reminderBounds(area, 387.4, position);
    const left = [-1184, -790, -396][POSITIONS.indexOf(position) % 3];
    expect(after).toEqual({
        x: left,
        y: position.startsWith('top') ? -14 : 366,
        width: 380,
        height: 388,
    });
    expect(before.x).toBe(after.x);
    expect(before.y - after.y).toBe(position.startsWith('top') ? 0 : 188);
});
it('keeps the original default and fits work areas smaller than a reminder', () => {
    expect(sanitizeSettings({ reminderPosition: 'oops' }, DEFAULT_SETTINGS).reminderPosition).toBe(
        'bottom-right',
    );
    expect(reminderBounds(area, 700)).toEqual({ x: -396, y: 274, width: 380, height: 480 });
    const tiny = { x: 10, y: 15, width: 310, height: 100 };
    expect(reminderBounds(tiny, 100)).toEqual(tiny);
});
