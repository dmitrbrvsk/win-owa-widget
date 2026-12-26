import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { exportStats } from '../src/main/export-stats';

const dialog = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ dialog: { showSaveDialog: dialog } }));
let dir: string;
beforeEach(() => {
    dir = mkdtempSync(nodePath.join(tmpdir(), 'owa-stats-export-'));
    dialog.mockReset();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const rows = [
    {
        date: '2026-12-07',
        meetings: 1,
        scheduledMinutes: 60,
        busyMinutes: 60,
        workMinutes: 540,
        busyWorkMinutes: 60,
        outsideWorkMinutes: 0,
        focusMinutes: 480,
        longestFocusMinutes: 480,
        recurringMeetings: 0,
        recurringMinutes: 0,
        allDay: 0,
    },
];
it('writes a CSV to the path explicitly selected in the native save dialog', async () => {
    const filePath = nodePath.join(dir, 'insights.csv');
    dialog.mockResolvedValue({ canceled: false, filePath });
    await expect(exportStats(rows, undefined, () => true)).resolves.toBe(true);
    expect(readFileSync(filePath, 'utf8')).toContain('2026-12-07,1,60,60');
});
it('does not write when the dialog is canceled or privacy/account changes', async () => {
    const path = nodePath.join(dir, 'cancel.csv');
    dialog.mockResolvedValue({ canceled: true, filePath: path });
    await expect(exportStats(rows, undefined, () => true)).resolves.toBe(false);
    let allowed = true;
    dialog.mockImplementation(() => {
        allowed = false;
        return Promise.resolve({ canceled: false, filePath: path });
    });
    await expect(exportStats(rows, undefined, () => allowed)).rejects.toThrow();
    expect(() => readFileSync(path)).toThrow();
});
