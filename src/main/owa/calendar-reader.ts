import { setTimeout as delay } from 'node:timers/promises';

import { type CalendarEvent, type EventDetails } from '../../shared/types';

import { CalendarViewLimitError, loadCalendarRange, parseCalendarView } from './calendar-range';
import { CategoryList } from './category-list';
import { OwaError, OwaResponseLimitError } from './http';
import { OwaJsonLimitError, parseOwaJson } from './json';
import { type OwaTransport } from './owa-transport';
import { defaultCalendarFolder, parseEventDetails } from './parse';
import { calendarEventPayload, calendarViewPayload, type FolderIdentifier } from './payloads';
import { windowsTimezoneId } from './timezone';

export class CalendarReader {
    private readonly categories = new CategoryList();
    private folder?: FolderIdentifier;
    private forceDistinguishedFolder = false;
    constructor(private readonly transport: OwaTransport) {}
    private async resolveFolder(signal?: AbortSignal): Promise<FolderIdentifier | undefined> {
        if (this.forceDistinguishedFolder) return undefined;
        if (this.folder) return this.folder;
        try {
            const res = await this.transport.service('GetCalendarFolders', {}, 'header', {
                signal,
            });
            if (res.status >= 200 && res.status < 300)
                this.folder = defaultCalendarFolder(parseOwaJson(res.text()));
        } catch (e) {
            // Only a server-side failure of this optional call falls back to the distinguished "calendar"
            // folder. Login, network and certificate problems are reported, not retried with a second login.
            if (
                e instanceof OwaError &&
                (e.kind !== 'server' || e.status === 429 || e.status === 503)
            )
                throw e;
        }
        return this.folder;
    }

    async fetchCalendarView(
        start: Date,
        end: Date,
        deadline?: AbortSignal,
    ): Promise<CalendarEvent[]> {
        const signal = deadline
            ? AbortSignal.any([this.transport.signal, deadline])
            : this.transport.signal;
        this.transport.assertActive(signal);
        const tz = (await windowsTimezoneId()) ?? 'UTC';
        try {
            const events = await loadCalendarRange(start, end, (from, until) =>
                this.fetchCalendarSlice(from, until, tz, signal),
            );
            return await this.categories.apply(events, this.transport, tz, signal);
        } catch (error) {
            this.transport.assertActive(signal);
            throw error;
        }
    }

    private async fetchCalendarSlice(
        start: Date,
        end: Date,
        tz: string,
        signal: AbortSignal,
    ): Promise<CalendarEvent[]> {
        const run = async () => {
            this.transport.assertActive(signal);
            const folder = await this.resolveFolder(signal);
            return this.transport.service(
                'GetCalendarView',
                calendarViewPayload(start, end, tz, folder),
                'header',
                { signal },
            );
        };

        // Exchange sometimes answers a fresh session with a transient 500 "Cannot create an
        // abstract class"; with a FolderId it is permanent on some builds → use the distinguished id.
        for (let attempt = 0; ; attempt++) {
            try {
                // eslint-disable-next-line no-await-in-loop -- Bounded recovery retries must observe the previous Exchange response before changing folders or retrying.
                const res = await this.transport.withSession(run, 'GetCalendarView', { signal });
                return parseCalendarView(parseOwaJson(res.text()), tz);
            } catch (e) {
                if (
                    e instanceof OwaJsonLimitError ||
                    (this.transport.hasSession && e instanceof OwaResponseLimitError)
                )
                    throw new CalendarViewLimitError();
                const abstractFault =
                    e instanceof OwaError &&
                    e.status === 500 &&
                    /abstract class/i.test(e.detail ?? '');
                if (!abstractFault || attempt >= 3) throw e;
                if (this.folder && !this.forceDistinguishedFolder) {
                    this.forceDistinguishedFolder = true;
                    this.folder = undefined;
                } else {
                    // eslint-disable-next-line no-await-in-loop -- Backoff belongs between successive recovery attempts, never in parallel with a request.
                    await delay(800 * (attempt + 1), undefined, { signal });
                }
            }
        }
    }

    async fetchDetails(itemId: string, changeKey?: string): Promise<EventDetails> {
        const tz = (await windowsTimezoneId()) ?? 'UTC';
        const res = await this.transport.withSession(
            () =>
                this.transport.service(
                    'GetCalendarEvent',
                    calendarEventPayload(itemId, changeKey, tz),
                    'body',
                    {
                        query: { ID: '-1725', AC: '1' },
                        headers: {
                            'X-OWA-ActionId': '-1725',
                            'X-OWA-ActionName': 'GetCalendarEventAction',
                            'X-OWA-Attempt': '1',
                        },
                    },
                ),
            'GetCalendarEvent',
        );
        return parseEventDetails(parseOwaJson(res.text()), itemId, changeKey);
    }
}
