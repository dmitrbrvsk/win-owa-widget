import { beforeEach, vi } from 'vitest';

import { OwaError } from '../src/main/owa/errors';
import { type CalendarEvent } from '../src/shared/types';

import { wire } from './accountRequestsMocks';

export const event: CalendarEvent = {
    id: 'old-account-meeting',
    changeKey: 'ck',
    title: 'Old account private meeting',
    start: new Date().toISOString(),
    end: new Date(Date.now() + 3_600_000).toISOString(),
    isAllDay: false,
    isCancelled: false,
    isOrganizer: false,
    responseType: 'accepted',
    isRecurring: false,
    categories: [],
    platform: 'generic',
};

beforeEach(() => {
    wire.jobs.length = 0;
    wire.clients.length = 0;
    wire.clearFails = false;
    wire.settingsFail = false;
    wire.notesFail = false;
    wire.password = undefined;
    vi.clearAllMocks();
    for (const call of [wire.details, wire.respond, wire.availability])
        call.mockRejectedValue(new OwaError('auth', 'Rejected'));
});
export { wire };
