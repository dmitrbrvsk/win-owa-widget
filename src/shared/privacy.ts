import { isEffectivelyCancelled } from './events';
import { type CalendarEvent } from './types';

function privateTitle(event: CalendarEvent, language: 'ru' | 'en') {
    if (event.showAs === 'free') return language === 'en' ? 'Free' : 'Свободно';
    return language === 'en' ? 'Busy' : 'Занято';
}

/** Explicit whitelist: new fields on an Exchange event cannot silently become visible. */
export function privateEvent(event: CalendarEvent, language: 'ru' | 'en' = 'ru'): CalendarEvent {
    return {
        id: event.id,
        ...(event.accountId ? { accountId: event.accountId } : {}),
        ...(event.accountColor ? { accountColor: event.accountColor } : {}),
        title: privateTitle(event, language),
        start: event.start,
        end: event.end,
        isAllDay: event.isAllDay,
        ...(event.showAs ? { showAs: event.showAs } : {}),
        platform: 'generic',
        isCancelled: isEffectivelyCancelled(event),
        isOrganizer: false,
        responseType: event.responseType,
        categories: [],
        isRecurring: false,
    };
}
