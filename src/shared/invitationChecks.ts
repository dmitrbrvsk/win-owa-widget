import { MAX_PEOPLE, statusOfDigit } from './availability';
import { emailKey, isEmail } from './email';
import { startOfDay } from './events';
import { detectMeetingUrl } from './meetingUrl';
import { pastStartNotice } from './pastStart';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type CreateMeetingInput,
    type Snapshot,
} from './types';

export const CHECKS = ['agenda', 'place', 'hours', 'domains', 'availability'] as const;
export type Check = (typeof CHECKS)[number];
export interface Rules {
    disabled: Check[];
    domains: string;
}
export function parseRules(raw: unknown): Rules {
    if (!raw || typeof raw !== 'object' || !('disabled' in raw) || !('domains' in raw))
        throw new Error('Invalid rules');
    const { domains, disabled } = raw;
    if (
        typeof domains !== 'string' ||
        domains.length > 500 ||
        domains
            .split(/[,;\s]+/)
            .filter(Boolean)
            .some((d) => !isEmail(`u@${d}`) || d.includes('@'))
    )
        throw new Error('Проверьте домены / Invalid domains');
    if (
        !Array.isArray(disabled) ||
        disabled.length > CHECKS.length ||
        disabled.some((x) => !CHECKS.includes(x))
    )
        throw new Error('Invalid rules');
    return { domains: domains.toLowerCase(), disabled: CHECKS.filter((c) => disabled.includes(c)) };
}

function mailboxDomain(email: string) {
    return emailKey(email).split('@', 2)[1];
}
function outsiders(input: CreateMeetingInput, domains: string, username: string) {
    const internal = new Set(
        domains
            .toLowerCase()
            .split(/[,;\s]+/)
            .filter(Boolean),
    );
    if (!internal.size && isEmail(username)) internal.add(mailboxDomain(username));
    if (!internal.size) return null;
    return [...input.requiredAttendees, ...input.optionalAttendees].filter(
        (email) => !internal.has(mailboxDomain(email)),
    );
}

function outsideHours({ isAllDay, start, end }: CreateMeetingInput, { settings }: Snapshot) {
    if (isAllDay) return false;
    const from = startOfDay(new Date(start));
    const to = new Date(from);
    const weekend = from.getDay() === 0 || from.getDay() === 6;
    from.setHours(settings.workdayStartHour);
    to.setHours(settings.workdayEndHour);
    return weekend || Date.parse(start) < from.getTime() || Date.parse(end) > to.getTime();
}

/** The meeting being edited, as it is in the calendar: its own guests are busy because of it. */
export interface OriginalMeeting {
    start: string;
    end: string;
    emails: readonly string[];
}

function classify(result: AvailabilityResult, email: string, original?: OriginalMeeting) {
    const row =
        result.self && emailKey(result.self.email) === emailKey(email)
            ? result.self
            : result.people.find((p) => emailKey(p.email) === emailKey(email));
    if (!row || row.failed) return 'unknown';
    const slots = Math.ceil(
        (Date.parse(result.end) - Date.parse(result.start)) / (result.slotMinutes * 60_000),
    );
    if (row.digits.length < slots) return 'unknown';
    const step = result.slotMinutes * 60_000;
    const invited = original?.emails.some((known) => emailKey(known) === emailKey(email));
    const status = new Set(
        Array.from(row.digits.slice(0, slots), (digit, i) => {
            const from = Date.parse(result.start) + i * step;
            const own =
                invited &&
                from < Date.parse(original!.end) &&
                from + step > Date.parse(original!.start);
            const found = statusOfDigit(digit);
            return own && (found === 'busy' || found === 'tentative') ? 'free' : found;
        }),
    );
    if (status.has('oof')) return 'away';
    if (status.has('busy')) return 'busy';
    if (status.has('nodata')) return 'unknown';
    if (status.has('tentative')) return 'tentative';
    return 'free';
}

type Load = (r: AvailabilityRequest, source?: string) => Promise<AvailabilityResult>;
async function checkPeople(
    input: CreateMeetingInput,
    snap: Snapshot,
    load: Load,
    ru: boolean,
    original?: OriginalMeeting,
) {
    const required = input.requiredAttendees;
    const people = [...required, ...input.optionalAttendees];
    const labels = ru
        ? {
              busy: 'Заняты обязательные участники',
              away: 'Нет на работе',
              tentative: 'Под вопросом',
              unknown: 'Занятость неизвестна',
          }
        : {
              busy: 'Required attendees busy',
              away: 'Out of office',
              tentative: 'Tentative',
              unknown: 'Unknown availability',
          };
    const groups: Record<keyof typeof labels, string[]> = {
        busy: [],
        away: [],
        tentative: [],
        unknown: [],
    };
    for (let i = 0; i < people.length; i += MAX_PEOPLE) {
        const emails = people.slice(i, i + MAX_PEOPLE);
        const { start, end } = input;
        try {
            // eslint-disable-next-line no-await-in-loop -- Keep batches within the service's single-request gate.
            const result = await load({ start, end, emails }, snap.selectedAccountId);
            for (const email of emails) {
                const status = classify(result, email, original);
                if (status === 'free' || (status === 'busy' && !required.includes(email))) continue;
                groups[status].push(email);
            }
        } catch {
            groups.unknown.push(...people.slice(i));
            break;
        }
    }
    return (Object.keys(groups) as Array<keyof typeof labels>).flatMap((k) =>
        groups[k].length ? [`${labels[k]} · ${groups[k].join(', ')}`] : [],
    );
}

function checkDomains(input: CreateMeetingInput, snap: Snapshot, ru: boolean, out: string[]) {
    const rules = snap.extraPreferences?.checks;
    const external = outsiders(input, rules?.domains ?? '', snap.settings.account.username);
    if (!external)
        out.push(
            ru
                ? 'Внутренние домены не заданы. Проверьте адреса вручную.'
                : 'Internal domains unknown. Review recipients manually.',
        );
    else if (external.length)
        out.push(`${ru ? 'Внешние адреса' : 'External addresses'} · ${external.join(', ')}`);
}

export async function invitationChecks(
    input: CreateMeetingInput,
    snap: Snapshot,
    load: Load,
    ru: boolean,
    original?: OriginalMeeting,
) {
    const out: string[] = [];
    if (!input.requiredAttendees.length && !input.optionalAttendees.length) return out;
    // Not one of the optional checks: an invitation to a time that has gone by is almost always a slip.
    if (input.start !== original?.start) out.push(...pastStartNotice(input.start, ru));
    const rules = snap.extraPreferences?.checks;
    const enabled = (key: Check) => !rules?.disabled.includes(key);
    if (enabled('agenda') && !input.body.replaceAll(/https?:\/\/\S+/gi, '').trim())
        out.push(ru ? 'Нет повестки' : 'No agenda');
    if (enabled('place') && !input.location.trim() && !detectMeetingUrl(input.body))
        out.push(
            ru ? 'Не указано место или ссылка на звонок' : 'Missing location or conference link',
        );
    if (enabled('hours') && outsideHours(input, snap))
        out.push(ru ? 'Вне рабочих часов или в выходной' : 'Outside work hours or on a weekend');
    if (enabled('domains')) {
        checkDomains(input, snap, ru, out);
    }
    if (enabled('availability')) out.push(...(await checkPeople(input, snap, load, ru, original)));
    return out;
}
