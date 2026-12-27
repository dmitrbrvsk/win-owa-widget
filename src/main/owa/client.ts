import {
    type AvailabilityResult,
    type CreateMeetingInput,
    type EditMeetingInput,
    type MeetingBefore,
    type PersonSuggestion,
    type ReplyOptions,
    type RsvpAction,
} from '../../shared/types';
import { log } from '../log';

import {
    organizationHierarchy as readOrganizationHierarchy,
    ownAddress as readOwnAddress,
    type PeopleTransport,
    personProfile as readPersonProfile,
} from './address-book';
import { fetchAvailability } from './availability-request';
import { removeCancelled, respondToEvent } from './calendar-actions';
import { CalendarReader } from './calendar-reader';
import { createInboxReader } from './ews-mail-transport';
import {
    cancelMeetingSoap,
    CREATE_ITEM_ACTION,
    createFailureText,
    createMeetingSoap,
    isTimeZoneCode,
    type MeetingField,
    parseCreateItemResponse,
    parseResolveNames,
    RESOLVE_NAMES_ACTION,
    RESOLVE_QUIET_CODES,
    resolveNamesSoap,
    UPDATE_ITEM_ACTION,
    updateFailureText,
    updateMeetingSoap,
} from './ews-meeting';
import { OwaError } from './http';
import { createMailClient } from './mail-client';
import { calendarItemSoap, GET_ITEM_ACTION, verifiedCalendarItem } from './occurrence';
import { type OwaClientOptions } from './owa-session';
import { OwaTransport } from './owa-transport';
import { type OrgHierarchy, type PersonProfile } from './people';
import { windowsTimezoneId } from './timezone';
import { disableAutoReply, readAutoReply, scheduleReply } from './vacation-reply';

export { type OwaClientOptions } from './owa-session';

export class OwaClient {
    private readonly transport: OwaTransport;
    private readonly calendar: CalendarReader;
    /** The signed-in user's address: undefined = not asked yet, null = could not be read. */
    private ownEmail?: string | null;
    constructor(options: OwaClientOptions) {
        this.transport = new OwaTransport(options);
        this.calendar = new CalendarReader(this.transport);
    }
    scheduleVacationReply(
        address: string,
        reply: Parameters<typeof scheduleReply>[2],
        check: () => void,
    ) {
        return scheduleReply(this.transport, address, reply, check);
    }
    mail(check?: () => void) {
        return {
            ...createMailClient(this.transport.mailTransport(check)),
            ...createInboxReader(this.transport),
            autoReply: async () => readAutoReply(this.transport, (await this.ownAddress()) ?? ''),
            disableAutoReply: async (guard: () => void) =>
                disableAutoReply(this.transport, (await this.ownAddress()) ?? '', guard),
        };
    }
    get base() {
        return this.transport.base;
    }
    get host() {
        return this.transport.host;
    }
    authenticate(signal?: AbortSignal) {
        return this.transport.authenticate(signal);
    }
    fetchCalendarView(start: Date, end: Date, deadline?: AbortSignal) {
        return this.calendar.fetchCalendarView(start, end, deadline);
    }
    fetchDetails(itemId: string, changeKey?: string) {
        return this.calendar.fetchDetails(itemId, changeKey);
    }
    /**
     * Creates the meeting (and sends the invitations when it has attendees). Not repeated on a failure:
     * a repeat after an unclear answer could send everyone a second invitation. Only "Exchange does
     * not know this time zone" is retried, and only for a meeting without attendees — that one goes
     * out with SendToNone, so the refused request cannot have mailed anyone. The response code is the
     * server's to write: with attendees it is no promise that nothing was sent, so nothing is repeated.
     */
    async createMeeting(meeting: CreateMeetingInput): Promise<void> {
        const zone = await windowsTimezoneId();
        const attempt = async (timeZoneId?: string) =>
            parseCreateItemResponse(
                (
                    await this.transport.ews(
                        createMeetingSoap(meeting, timeZoneId),
                        CREATE_ITEM_ACTION,
                        'CreateItem',
                        45_000,
                        true,
                    )
                ).text(),
            );
        const mailsNobody =
            meeting.requiredAttendees.length + meeting.optionalAttendees.length === 0;
        let outcome = await attempt(zone);
        if (!outcome.ok && isTimeZoneCode(outcome.code)) {
            if (!mailsNobody || meeting.isAllDay) {
                log.warn(
                    `createMeeting: Exchange refused the time zone (${outcome.code}); not repeated, the invitations may already be out`,
                );
                throw new OwaError(
                    'server',
                    'Exchange не принял часовой пояс этого компьютера. Приглашения могли уже уйти — проверьте календарь, прежде чем отправлять ещё раз',
                    undefined,
                    outcome.code,
                );
            }
            log.warn(
                `createMeeting: Exchange refused the time zone (${outcome.code}); repeating without it`,
            );
            outcome = await attempt();
        }
        if (!outcome.ok) {
            log.warn(
                `createMeeting: not created (${outcome.kind}${outcome.code ? `, ${outcome.code}` : ''})`,
            );
            throw new OwaError('server', createFailureText(outcome), undefined, outcome.code);
        }
        log.info('createMeeting: created');
    }

    /** Without a change key, any version that Exchange still reports as cancelled is removed. */
    deleteCancelled(id: string, changeKey: string | undefined, check?: () => void) {
        return removeCancelled(this.transport, id, changeKey, check);
    }

    /** Accept only individual calendar items, including exceptions to a series. */
    async verifyCalendarItem(id: string) {
        const res = await this.transport.ews(
            calendarItemSoap(id),
            GET_ITEM_ACTION,
            'GetItem',
            30_000,
        );
        return verifiedCalendarItem(res.text(), id);
    }

    /**
     * Changes a meeting that already exists, telling whoever is invited. Never repeated on a failure:
     * a second UpdateItem after an unclear answer would mail everyone a second "updated" notice.
     */
    async updateMeeting(
        before: MeetingBefore,
        after: EditMeetingInput,
        fields: readonly MeetingField[],
    ): Promise<void> {
        const zone = await windowsTimezoneId();
        const outcome = parseCreateItemResponse(
            (
                await this.transport.ews(
                    updateMeetingSoap(before, after, fields, zone),
                    UPDATE_ITEM_ACTION,
                    'UpdateItem',
                    45_000,
                    true,
                )
            ).text(),
        );
        if (!outcome.ok) {
            log.warn(
                `updateMeeting: not changed (${outcome.kind}${outcome.code ? `, ${outcome.code}` : ''})`,
            );
            throw new OwaError('server', updateFailureText(outcome), undefined, outcome.code);
        }
        log.info(`updateMeeting: changed (${fields.length} field(s))`);
    }

    /** Calls the meeting off and tells everyone invited. Never repeated, for the same reason. */
    async cancelMeeting(id: string, changeKey: string | undefined): Promise<void> {
        const outcome = parseCreateItemResponse(
            (
                await this.transport.ews(
                    cancelMeetingSoap(id, changeKey),
                    CREATE_ITEM_ACTION,
                    'CancelCalendarItem',
                    45_000,
                    true,
                )
            ).text(),
        );
        if (!outcome.ok) {
            log.warn(
                `cancelMeeting: not cancelled (${outcome.kind}${outcome.code ? `, ${outcome.code}` : ''})`,
            );
            throw new OwaError('server', updateFailureText(outcome), undefined, outcome.code);
        }
        log.info('cancelMeeting: cancelled');
    }

    /** Directory lookup for the recipients field: at most 8 people with a valid SMTP address. */
    async resolveNames(query: string): Promise<PersonSuggestion[]> {
        const res = await this.transport.ews(
            resolveNamesSoap(query),
            RESOLVE_NAMES_ACTION,
            'ResolveNames',
            15_000,
        );
        const { people, code } = parseResolveNames(res.text(), 8);
        if (!people.length && code && !RESOLVE_QUIET_CODES.includes(code))
            throw new OwaError('server', `Exchange: ${code}`);
        return people;
    }

    private peopleTransport(): PeopleTransport {
        return {
            serviceJson: (action, payload) =>
                this.transport.withSession(
                    () => this.transport.service(action, payload, 'header'),
                    action,
                ),
            ewsResolve: (soap) =>
                this.transport.ews(soap, RESOLVE_NAMES_ACTION, 'ResolveNames', 15_000),
        };
    }

    /** Someone's place in the Exchange organization chart; undefined when the address book has nobody. */
    organizationHierarchy(email: string): Promise<OrgHierarchy | undefined> {
        return readOrganizationHierarchy(email, this.peopleTransport());
    }

    /** Full address book profile: title, department, office, manager; OWA JSON first, EWS SOAP after. */
    personProfile(email: string): Promise<PersonProfile | undefined> {
        return readPersonProfile(email, this.peopleTransport());
    }

    // ---------- EWS ----------

    async respond(
        itemId: string,
        changeKey: string | undefined,
        action: RsvpAction,
        message?: string,
        options?: ReplyOptions,
    ): Promise<void> {
        return respondToEvent(this.transport, { itemId, changeKey, action, options, message });
    }

    /**
     * The signed-in user's SMTP address, from the session configuration OWA's own page loads at
     * start-up. A server that does not answer this (or answers in another shape) just leaves it
     * unknown: the caller then reads the user's own availability from the synced calendar.
     */
    async ownAddress(): Promise<string | undefined> {
        if (this.ownEmail !== undefined) return this.ownEmail ?? undefined;
        const found = await readOwnAddress(this.peopleTransport());
        this.ownEmail = found ?? null;
        log.info(`own address: ${this.ownEmail ? 'known' : 'not available'}`);
        return this.ownEmail ?? undefined;
    }

    /**
     * Free/busy of `emails` (already validated) over [start, end) in 30-minute steps, through EWS
     * GetUserAvailability. The user's own mailbox is asked for in the same call when its address is
     * known. A mailbox the server cannot answer for (no permission, not found) is "no data" for that
     * person; only a failure of the whole call is an error.
     */
    getAvailability(
        emails: string[],
        start: Date,
        end: Date,
        check?: () => void,
    ): Promise<AvailabilityResult> {
        return fetchAvailability(emails, start, end, {
            ownAddress: () => this.ownAddress(),
            ensureSession: async () => {
                if (!this.transport.hasSession) await this.transport.authenticate(); // a GET first, as for the other EWS call
            },
            ewsAvailability: (body) => this.transport.availability(body, check),
        });
    }

    dispose() {
        this.transport.dispose();
    }
}
