import { allDayWhen, showAsLabel } from './meeting-options';
import { oneLine } from './text';
import { type CreateMeetingInput, type EditMeetingInput, type MeetingBefore } from './types';

export type ConfirmLang = 'ru' | 'en';

/** How many recipients the dialog lists before "and N more". */
export const MAX_LISTED_RECIPIENTS = 15;

/** How many characters of the description the dialog shows. */
export const MAX_BODY_SHOWN = 200;

/** How many characters of the subject and the place the dialog shows. */
export const MAX_FIELD_SHOWN = 120;

/**
 * One line of at most `max` characters, and when there was more, it says so instead of ending
 * quietly: a subject padded with spaces (or with characters `clean` removes) must not be able to
 * look empty or short while a much longer one is sent.
 */
export function shown(text: string, max: number, ru: boolean): string {
    const line = oneLine(text, max);
    const rest = [...text.trim()].length - [...line].length;
    return rest > 0
        ? `${line}… ${ru ? `(всего ${[...text.trim()].length} символов)` : `(${[...text.trim()].length} characters in all)`}`
        : line;
}

export interface ConfirmText {
    message: string;
    detail: string;
    /** [cancel, send]: cancel is the default and the answer to Esc. */
    buttons: [string, string];
}

/** Russian dative for "N участникам": 1 → участнику, others → участникам. */
export function attendeesRu(n: number): string {
    return n % 10 === 1 && n % 100 !== 11 ? 'участнику' : 'участникам';
}

/** "вт, 7 октября 2026 г., 10:00–11:00" (a meeting that crosses midnight shows both ends in full). */
export function formatWhen(
    startIso: string,
    endIso: string,
    lang: ConfirmLang,
    timeZone?: string,
): string {
    const locale = lang === 'en' ? 'en-GB' : 'ru-RU';
    const start = new Date(startIso);
    const end = new Date(endIso);
    const day: Intl.DateTimeFormatOptions = {
        weekday: 'short',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone,
    };
    const time: Intl.DateTimeFormatOptions = {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone,
    };
    const dayOf = (d: Date) => d.toLocaleDateString(locale, day);
    const timeOf = (d: Date) => d.toLocaleTimeString(locale, time);
    if (dayOf(start) === dayOf(end)) return `${dayOf(start)}, ${timeOf(start)}–${timeOf(end)}`;
    return `${dayOf(start)}, ${timeOf(start)} – ${dayOf(end)}, ${timeOf(end)}`;
}

// ---------- Changing and calling off a meeting ----------

const WEEKDAY_RU = [
    'воскресеньям',
    'понедельникам',
    'вторникам',
    'средам',
    'четвергам',
    'пятницам',
    'субботам',
];

const WEEKDAY_EN = [
    'Sundays',
    'Mondays',
    'Tuesdays',
    'Wednesdays',
    'Thursdays',
    'Fridays',
    'Saturdays',
];

/** Russian for "N повторений": 1 → повторение, 2-4 → повторения, else повторений. */
function timesRu(n: number): string {
    const ten = n % 10;
    const hundred = n % 100;
    if (ten === 1 && hundred !== 11) return `${n} повторение`;
    if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return `${n} повторения`;
    return `${n} повторений`;
}

/**
 * The repetition in words, for the dialog: "Каждую неделю по вторникам, 10 повторений". A person must
 * be able to see that pressing Send puts the meeting in other people's calendars ten times, not once.
 */
export function recurrenceText(m: CreateMeetingInput, lang: ConfirmLang, timeZone = 'UTC'): string {
    const ru = lang !== 'en';
    const r = m.recurrence;
    if (!r || r.kind === 'none' || !r.end) return '';
    const day = new Date(m.start).getDay();
    const how = ru
        ? {
              daily: 'Каждый день',
              weekdays: 'Каждый будний день',
              weekly: `Каждую неделю по ${WEEKDAY_RU[day]}`,
              biweekly: `Каждые две недели по ${WEEKDAY_RU[day]}`,
          }
        : {
              daily: 'Every day',
              weekdays: 'Every weekday',
              weekly: `Every week on ${WEEKDAY_EN[day]}`,
              biweekly: `Every two weeks on ${WEEKDAY_EN[day]}`,
          };
    const countLabel = (n: number) => (ru ? timesRu(n) : `${n} ${n === 1 ? 'time' : 'times'}`);
    const until =
        r.end.kind === 'count'
            ? countLabel(r.end.count)
            : `${ru ? 'до' : 'until'} ${new Date(`${r.end.date}T12:00:00Z`).toLocaleDateString(ru ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone })}`;
    return `${how[r.kind]}, ${until}`;
}

export function meetingWhen(
    m: Pick<CreateMeetingInput, 'start' | 'end' | 'isAllDay'>,
    lang: ConfirmLang,
    timeZone?: string,
) {
    return m.isAllDay
        ? allDayWhen(m.start, m.end, lang, timeZone)
        : formatWhen(m.start, m.end, lang, timeZone);
}

export function confirmationOptions(m: CreateMeetingInput, lang: ConfirmLang): string[] {
    const ru = lang === 'ru';
    return [
        ...(m.showAs ? [`${ru ? 'Занятость' : 'Show as'}: ${showAsLabel(m.showAs, lang)}`] : []),
        ...(m.isPrivate ? [ru ? 'Личное событие в Exchange' : 'Private event in Exchange'] : []),
    ];
}

export function optionChanges(
    before: MeetingBefore,
    after: EditMeetingInput,
    fields: readonly string[],
    lang: ConfirmLang,
): string[] {
    const lines: string[] = [];
    const ru = lang === 'ru';
    if (fields.includes('isAllDay'))
        lines.push(
            ru
                ? `Весь день: ${after.isAllDay ? 'да' : 'нет'}`
                : `All day: ${after.isAllDay ? 'yes' : 'no'}`,
        );
    if (fields.includes('showAs'))
        lines.push(
            changeLine(
                ru ? 'Занятость' : 'Show as',
                showAsLabel(before.showAs, lang),
                showAsLabel(after.showAs, lang),
                ru,
            ),
        );
    if (fields.includes('isPrivate'))
        lines.push(
            ru
                ? `Личное в Exchange: ${after.isPrivate ? 'да' : 'нет'}`
                : `Private in Exchange: ${after.isPrivate ? 'yes' : 'no'}`,
        );
    return lines;
}

/** One field as it changes: "Тема: Синк → Синк по релизу". Both sides are cleaned and clipped. */
export function changeLine(label: string, from: string, to: string, ru: boolean): string {
    const left = oneLine(from, 60) || (ru ? '(пусто)' : '(empty)');
    const right = oneLine(to, 60) || (ru ? '(пусто)' : '(empty)');
    return `${label}: ${left} → ${right}`;
}
