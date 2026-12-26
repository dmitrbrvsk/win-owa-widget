import { describe, expect, it } from 'vitest';

import { trayPresentation } from '../src/shared/status';
import { type CalendarEvent } from '../src/shared/types';

import { event as fixture } from './calendarFixture';

const NOW = new Date(2027, 0, 11, 9);
const after = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString();
const ev = (start: number, end: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
    ...fixture,
    id: 'row',
    title: 'Review',
    isAllDay: false,
    isCancelled: false,
    isOrganizer: false,
    responseType: 'accepted',
    start: after(start),
    end: after(end),
    ...extra,
});
const invite = () =>
    ev(3600, 5400, { id: 'invitation', changeKey: 'ck', responseType: 'notResponded' });
describe('tray display modes', () => {
    it('keeps smart as the default, with a continuous countdown on request', () => {
        const later = ev(7200, 9000);
        expect(trayPresentation([later], NOW)).toEqual(trayPresentation([later], NOW, 'smart'));
        expect(trayPresentation([later], NOW).badge).toBeUndefined();
        expect(trayPresentation([later], NOW, 'countdown', 'en').badge).toBe('2h');
        expect(trayPresentation([ev(180_000, 181_000)], NOW, 'countdown').badge).toBe('2д');
        expect(trayPresentation([], NOW, 'countdown').badge).toBeUndefined();
        expect(trayPresentation([ev(-1800, 360)], NOW, 'countdown').badge).toBe('6');
    });
    it('shows availability without the countdown, keeps invitations and skips free entries', () => {
        const status = (event: CalendarEvent) => trayPresentation([event, invite()], NOW, 'status');
        expect(status(ev(-90, 60, { showAs: 'free' })).mark).toBe('free');
        expect(status(ev(-90, 60)).mark).toBe('busy');
        expect(status(ev(50, 90))).toMatchObject({
            mark: 'next',
            invites: 1,
            pulseUntil: undefined,
            badge: undefined,
        });
    });
});
