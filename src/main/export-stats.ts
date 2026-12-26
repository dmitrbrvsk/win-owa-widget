import { type BrowserWindow, dialog } from 'electron';
import { writeFile } from 'node:fs/promises';
import nodePath from 'node:path';

import { statsCsv } from '../shared/stats-csv';

import { RequestGate } from './limits';

const exportGate = new RequestGate(1, 6, 60_000);

export async function exportStats(
    raw: unknown,
    parent: BrowserWindow | undefined,
    stillAllowed: () => boolean,
): Promise<boolean> {
    const release = exportGate.enter();
    try {
        if (!stillAllowed()) throw new Error('Statistics export unavailable');
        const csv = statsCsv(raw);
        const options = {
            defaultPath: 'owa-meeting-insights.csv',
            title: 'Meeting Insights CSV',
            filters: [{ name: 'CSV', extensions: ['csv'] }],
        };
        const result = parent
            ? await dialog.showSaveDialog(parent, options)
            : await dialog.showSaveDialog(options);
        if (result.canceled || !result.filePath) return false;
        if (!stillAllowed()) throw new Error('Account or privacy mode changed');
        if (nodePath.extname(result.filePath).toLowerCase() !== '.csv')
            throw new Error('Choose a .csv file');
        await writeFile(result.filePath, csv, 'utf8');
        return true;
    } finally {
        release();
    }
}
