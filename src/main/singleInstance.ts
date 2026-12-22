import { app } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describeError, log } from './log';

const VERSION = app.getVersion();
const sleep = (ms: number) =>
    new Promise<void>((r) => {
        setTimeout(r, ms);
    });

export const instanceFile = () => nodePath.join(app.getPath('userData'), 'instance.json');

/** The running instance leaves its version here, so a second launch knows whether to wait for a handover. */
function runningVersion(): string | undefined {
    try {
        return (JSON.parse(readFileSync(instanceFile(), 'utf8')) as { version?: string }).version;
    } catch {
        return undefined;
    }
}

/**
 * One instance at a time. The same build launched again just brings the running popup forward and
 * exits. A different build asks the running one to quit and waits for the lock (builds before 0.1.6
 * do not answer, so the wait ends in a dialog that says where to close them).
 */
export async function acquireSingleInstance(): Promise<'ok' | 'same' | 'busy'> {
    const sameBuild = runningVersion() === VERSION;
    for (let attempt = 0; attempt < 40; attempt++) {
        if (app.requestSingleInstanceLock({ version: VERSION, attempt })) {
            try {
                mkdirSync(app.getPath('userData'), { recursive: true });
                writeFileSync(
                    instanceFile(),
                    JSON.stringify({ version: VERSION, pid: process.pid }),
                );
            } catch (e) {
                log.warn(`instance marker not written: ${describeError(e)}`);
            }
            return 'ok';
        }
        if (sameBuild) return 'same';
        // eslint-disable-next-line no-await-in-loop -- Single-instance handover polls the native lock sequentially with a bounded delay.
        await sleep(250);
    }
    return 'busy';
}
