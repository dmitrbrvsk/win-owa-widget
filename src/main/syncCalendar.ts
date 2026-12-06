import { localCalendarRange } from '../shared/availability';

import { type OwaClient } from './owa/client';
import { OwaError } from './owa/errors';

const SYNC_TIMEOUT_MS = 60_000;

/** Use one deadline for authentication, folder discovery and every calendar slice. */
export async function syncCalendar(client: OwaClient) {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            const error = new OwaError('network', 'Истекло время синхронизации календаря');
            controller.abort(error);
            reject(error);
        }, SYNC_TIMEOUT_MS);
    });
    try {
        const { start, end } = localCalendarRange(new Date());
        // Electron session operations can be pending when the deadline fires. Release the caller
        // promptly as well as aborting network requests and preventing subsequent slices.
        return await Promise.race([
            client.fetchCalendarView(start, end, controller.signal),
            deadline,
        ]);
    } finally {
        clearTimeout(timer);
    }
}
