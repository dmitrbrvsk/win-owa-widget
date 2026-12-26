import { type Rectangle } from 'electron';

import { type ReminderPosition } from '../shared/reminder-options';

/** Electron work areas use device-independent pixels and can have negative origins. */
export function reminderBounds(
    area: Rectangle,
    requested: number,
    position: ReminderPosition = 'bottom-right',
): Rectangle {
    const width = Math.min(380, area.width);
    const height = Math.min(Math.max(120, Math.ceil(requested)), 480, area.height);
    const dx = area.width - width;
    const dy = area.height - height;
    const xMargin = Math.min(16, Math.floor(dx / 2));
    const yMargin = Math.min(16, Math.floor(dy / 2));
    let x = Math.floor(dx / 2);
    if (position.endsWith('left')) x = xMargin;
    if (position.endsWith('right')) x = dx - xMargin;
    const y = position.startsWith('top') ? yMargin : dy - yMargin;
    return { x: area.x + x, y: area.y + y, width, height };
}
