import { MAX_REPLY_COMMENT } from './limits';
import { clean, oneLine } from './text';
import { type MeetingReplyInput } from './types';
import { parseIsoInstant } from './validate-recurrence';
import { fail, isObj, parseId, parseRsvpAction } from './validation-fields';

/** The text typed into the recipients field, for a directory lookup: one clean line of 2–100 characters, or null when it is too short. */
export function parsePeopleQuery(v: unknown): string | null {
    if (typeof v !== 'string' || v.length > 2000) return fail('Недопустимый запрос');
    const q = oneLine(v, 100);
    return q.length >= 2 ? q : null;
}

// ---------- Reply to an invitation ----------

/** A proposed time is a slot in a day, not a trip: at most this long, and not further than a year away. */
const MAX_PROPOSAL_LENGTH_MS = 12 * 3_600_000;

const MAX_PROPOSAL_DISTANCE_MS = 366 * 24 * 3_600_000;

/** A proposal for a slot that began a few minutes ago is still a proposal made now. */
const PROPOSAL_GRACE_MS = 5 * 60_000;

/**
 * The answer to an invitation that carries words. Strict, like the other mail-sending requests: a bad
 * value is an error for the caller, never something quietly trimmed. The meeting itself is looked up
 * by the main process from the id, so a window cannot say who the organizer is or what the meeting was.
 */
export function parseMeetingReply(raw: unknown, now: Date = new Date()): MeetingReplyInput {
    if (!isObj(raw)) return fail('Недопустимые данные ответа');
    const eventId = parseId(raw.eventId);
    const action = parseRsvpAction(raw.action);
    const comment =
        raw.comment === undefined || raw.comment === null ? '' : replyComment(raw.comment);
    let proposal: MeetingReplyInput['proposal'];
    if (raw.proposal !== undefined && raw.proposal !== null) {
        if (!isObj(raw.proposal)) return fail('Недопустимое время');
        const start = parseIsoInstant(raw.proposal.start);
        const end = parseIsoInstant(raw.proposal.end);
        if (start === null || end === null) return fail('Недопустимые дата или время');
        if (end <= start) fail('Предложенное время должно заканчиваться позже, чем начинается');
        if (end - start > MAX_PROPOSAL_LENGTH_MS)
            fail('Предложенное время не может быть длиннее 12 часов');
        if (start < now.getTime() - PROPOSAL_GRACE_MS) fail('Предложенное время уже прошло');
        if (start - now.getTime() > MAX_PROPOSAL_DISTANCE_MS)
            fail('Предложенное время должно быть не дальше года от сегодняшнего дня');
        proposal = { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
    }
    if (!comment && !proposal) fail('Напишите комментарий или предложите время');
    validateScope(raw.series, proposal);
    return {
        eventId,
        ...(raw.expectedChangeKey === undefined
            ? {}
            : { expectedChangeKey: parseId(raw.expectedChangeKey) }),
        action,
        comment,
        ...(proposal ? { proposal } : {}),
        ...(raw.series ? { series: true } : {}),
    };
}

function validateScope(series: unknown, proposal: MeetingReplyInput['proposal']) {
    if (series !== undefined && typeof series !== 'boolean') return fail('Некорректная серия');
    if (series && proposal) return fail('Выберите отдельный повтор');
}

function replyComment(v: unknown): string {
    if (typeof v !== 'string' || v.length > MAX_REPLY_COMMENT * 4)
        return fail('Комментарий: недопустимое значение');
    const t = clean(v.replaceAll(/\r\n?/g, '\n'), MAX_REPLY_COMMENT * 2).trim();
    if (t.length > MAX_REPLY_COMMENT) fail(`Комментарий: не длиннее ${MAX_REPLY_COMMENT} символов`);
    return t;
}
