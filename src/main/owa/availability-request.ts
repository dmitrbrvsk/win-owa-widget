// EWS GetUserAvailability call and its parsing, kept out of the large client.
import { SLOT_MINUTES } from '../../shared/availability';
import { normalizeEmail } from '../../shared/email';
import { type AvailabilityResult } from '../../shared/types';
import { log } from '../log';

import {
    availabilityTimeZone,
    parseAvailabilityResponse,
    soapFaultCode,
    userAvailabilitySoap,
} from './availability';
import { type HttpResponse, OwaError } from './http';

export interface AvailabilityTransport {
    ownAddress(): Promise<string | undefined>;
    ensureSession(): Promise<void>;
    ewsAvailability(soap: string): Promise<HttpResponse>;
}

/**
 * Free/busy of `emails` (already validated) over [start, end) in 30-minute steps, through EWS
 * GetUserAvailability. The user's own mailbox is asked for in the same call when its address is
 * known. A mailbox the server cannot answer for (no permission, not found) is "no data" for that
 * person; only a failure of the whole call is an error.
 */
export async function fetchAvailability(
    emails: string[],
    start: Date,
    end: Date,
    transport: AvailabilityTransport,
): Promise<AvailabilityResult> {
    const typed = emails.map(normalizeEmail);
    await transport.ensureSession();
    const own = await transport.ownAddress();
    const asked = own ? [own, ...typed.filter((e) => e !== own)] : typed;
    const base = {
        start: start.toISOString(),
        end: end.toISOString(),
        slotMinutes: SLOT_MINUTES,
    };
    if (!asked.length) return { ...base, people: [] };

    const body = userAvailabilitySoap(asked, start, end, availabilityTimeZone(start), SLOT_MINUTES);
    let res: HttpResponse;
    try {
        res = await transport.ewsAvailability(body);
    } catch (e) {
        // A SOAP fault is an HTTP 500 whose body names the reason.
        const code =
            e instanceof OwaError && e.kind === 'server'
                ? soapFaultCode(e.detail ?? '')
                : undefined;
        if (code)
            throw new OwaError(
                'server',
                `Exchange: ${code}`,
                e instanceof OwaError ? e.status : undefined,
            );
        throw e;
    }
    const parsed = parseAvailabilityResponse(res.text(), asked, start.getTime(), end.getTime());
    log.info(
        `availability: ${asked.length} mailboxes asked, ${parsed.answered} answered, ${parsed.people.filter((p) => p.failed).length} without data`,
    );
    if (!parsed.answered)
        throw new OwaError(
            'server',
            parsed.fault ? `Exchange: ${parsed.fault}` : 'Exchange не вернул данных о занятости',
        );

    const byEmail = new Map(parsed.people.map((p) => [p.email, p]));
    const self = own ? byEmail.get(own) : undefined;
    return {
        ...base,
        self: self && !self.failed ? self : undefined,
        people: typed.map((e) => byEmail.get(e)!),
    };
}
