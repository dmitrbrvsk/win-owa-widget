import { teamStats } from '../shared/team-stats';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type CalendarEvent,
    type PersonSuggestion,
    type StatsRequest,
} from '../shared/types';

import { type OrgHierarchy, type PersonProfile } from './owa/people';
import { type CalendarRuntime } from './calendar-runtime';
import {
    demoAvailability,
    demoDetails,
    demoOrg,
    demoPeople,
    demoProfile,
    demoStatsEvents,
} from './demo';
import { RequestGate } from './limits';
import { describeError, log } from './log';
import { SerialQueue } from './serial-queue';

export class CalendarQueries {
    /** The grid, the team panel, a slot watch and the invitation check may ask at once: they take turns. */
    private readonly availabilityQueue = new SerialQueue();
    /** Free/busy lookups: one at a time and 30 in ten minutes, whatever the window asks for. */
    private readonly availabilityGate = new RequestGate(1, 30, 10 * 60_000);
    private readonly peopleGate = new RequestGate(1, 30, 10 * 60_000);
    /**
     * The statistics window: one calendar view per period, one at a time. A period costs the server
     * more than a day does, so fewer are allowed than free/busy lookups — switching the period a few
     * times is fine, a page in a loop is not.
     */
    private readonly statsGate = new RequestGate(1, 20, 10 * 60_000);
    constructor(private readonly runtime: CalendarRuntime) {}
    /**
     * Directory suggestions for the recipients field. A failure only means "no suggestions": typing an
     * address by hand still works. Nothing here logs the query (it is what the person is typing).
     */
    async resolvePeople(query: string): Promise<PersonSuggestion[]> {
        if (this.runtime.demo) return demoPeople(query);
        if (!this.runtime.client || this.runtime.authLatched) return [];
        try {
            return await this.runtime.request((client) => client.resolveNames(query));
        } catch (e) {
            log.warn(`resolve: failed: ${describeError(e)}`);
            return [];
        }
    }

    /**
     * Free/busy for the people in `req` (already validated) and, when the server tells, the user's
     * own mailbox. Demo mode answers with fictional data and makes no request.
     */
    availability(req: AvailabilityRequest, check?: () => void): Promise<AvailabilityResult> {
        const { generation } = this.runtime;
        return this.availabilityQueue.run(async () => {
            // A request that waited for its turn belongs to the account it was made for.
            this.runtime.assertGeneration(generation);
            check?.();
            return this.requestAvailability(req, check);
        });
    }

    private async requestAvailability(
        req: AvailabilityRequest,
        check?: () => void,
    ): Promise<AvailabilityResult> {
        const release = this.availabilityGate.enter();
        try {
            if (this.runtime.demo) return demoAvailability(req);
            return await this.runtime.request((client) =>
                client.getAvailability(req.emails, new Date(req.start), new Date(req.end), check),
            );
        } catch (e) {
            // Counts and kinds only: the addresses the person typed never go to the log.
            log.warn(`availability: failed: ${describeError(e)}`);
            throw e;
        } finally {
            release();
        }
    }

    private readonly teamGate = new RequestGate(1, 4, 10 * 60_000);

    async teamHours(req: StatsRequest, check: () => void) {
        const release = this.teamGate.enter();
        try {
            const events = await this.statsEvents(req);
            return await teamStats(
                events,
                req,
                async (event) => {
                    const data = this.runtime.demo
                        ? demoDetails(event)
                        : await this.runtime.request((client) =>
                              client.fetchDetails(event.id, event.changeKey),
                          );
                    return data.attendees;
                },
                check,
            );
        } finally {
            release();
        }
    }

    // ---------- Address book beyond search ----------

    /** Someone's place in the Exchange organization chart; undefined when the address book has nobody. */
    async organizationHierarchy(email: string): Promise<OrgHierarchy | undefined> {
        if (this.runtime.demo) return demoOrg();
        return this.runtime.request(
            (client) => client.organizationHierarchy(email),
            this.peopleGate,
        );
    }

    async personProfile(email: string): Promise<PersonProfile | undefined> {
        if (this.runtime.demo) return demoProfile(email);
        return this.runtime.request((client) => client.personProfile(email), this.peopleGate);
    }

    /** The signed-in user's own SMTP address, when Exchange tells it. */
    async ownAddress(): Promise<string | undefined> {
        if (this.runtime.demo) return 'demo.me@example.com';
        if (!this.runtime.client || this.runtime.authLatched) return undefined;
        try {
            return await this.runtime.request((client) => client.ownAddress());
        } catch {
            return undefined;
        }
    }

    /**
     * The meetings of one period (already validated: at most 60 days) for the statistics window.
     * The period is requested from Exchange with the same bounded calendar query used by sync.
     * The answer is not cached and does not replace the synced list: it belongs to that window only.
     */
    async statsEvents(req: StatsRequest): Promise<CalendarEvent[]> {
        const release = this.statsGate.enter();
        try {
            if (this.runtime.demo) return demoStatsEvents(req);
            if (!this.runtime.client) throw new Error('Аккаунт не настроен');
            // After a wrong password the login is not tried again by itself (it could lock the domain account).
            if (this.runtime.authLatched)
                throw new Error('Вход в Exchange не удался. Проверьте логин и пароль в настройках');
            return await this.runtime.request((client) =>
                client.fetchCalendarView(new Date(req.start), new Date(req.end)),
            );
        } catch (e) {
            // Counts and kinds only: what the period holds never goes to the log.
            log.warn(`stats: failed: ${describeError(e)}`);
            throw e;
        } finally {
            release();
        }
    }
}
