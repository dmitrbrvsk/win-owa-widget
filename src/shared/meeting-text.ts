import { addDays, startOfDay } from './events';
import { dateText, localDate, timeText } from './meeting-form';
import { type ParticipantGroup } from './types';

const days = [
    ['воскресенье', 'sunday'],
    ['понедельник', 'monday'],
    ['вторник', 'tuesday'],
    ['среду', 'wednesday'],
    ['четверг', 'thursday'],
    ['пятницу', 'friday'],
    ['субботу', 'saturday'],
];
// Consume punctuation only at the end of a complete schedule token. The subject,
// guest addresses and decimal numbers must keep their original punctuation.
function scheduleToken(pattern: string) {
    return new RegExp(String.raw`(?:^|\s)${pattern}[.,;:!?…]*(?=\s|$)`, 'iu');
}
const dayPattern = scheduleToken(
    String.raw`(?:(?:в|во|on)\s+)?(${days
        .flat()
        .join('|')}|сегодня|завтра|послезавтра|today|tomorrow)`,
);
// The suffix is optional with minutes, but required for a bare hour.
const meridiem = String.raw`\s*([ap])(?:\.\s*)?m`;
const clockPattern = scheduleToken(
    String.raw`(?:(?:в|at)\s+)?(\d{1,2})(?::(\d{2})(?:${meridiem})?|${meridiem})`,
);
const afterPattern = scheduleToken(
    String.raw`(?:через|in)\s+(\d{1,4})\s*(мин(?:ут[уы]?)?|minutes?|mins?|час(?:а|ов)?|hours?|hrs?)`,
);
const durationPattern = scheduleToken(
    String.raw`(?:(?:на|for)\s+)?(?:(\d{1,4})\s*(мин(?:ут[уы]?)?|minutes?|mins?|час(?:а|ов)?|hours?|hrs?)|час|an hour)`,
);
const repeated = scheduleToken('(?:каждый будний день|по будням|every weekday)');
const morning = scheduleToken('(?:утром|morning|in the morning)');

function minutes(match: RegExpMatchArray) {
    if (!match[1]) return 60;
    return Number(match[1]) * (/^(час|h)/i.test(match[2]) ? 60 : 1);
}

function relativeDay(word: string | undefined, now: Date) {
    if (!word || word === 'сегодня' || word === 'today') return startOfDay(now);
    if (word === 'послезавтра') return startOfDay(now, 2);
    if (word === 'завтра' || word === 'tomorrow') return startOfDay(now, 1);
    const index = days.findIndex((pair) => pair.includes(word));
    return startOfDay(now, (index - now.getDay() + 7) % 7);
}

function wallClock(day: Date, clock: RegExpMatchArray) {
    let hour = Number(clock[1]);
    const period = (clock[3] ?? clock[4])?.toLowerCase();
    if (period) {
        if (hour < 1 || hour > 12) throw new Error('Проверьте время / Invalid time');
        hour = (hour % 12) + (period === 'p' ? 12 : 0);
    }
    const time = `${String(hour).padStart(2, '0')}:${clock[2] ?? '00'}`;
    const start = localDate(dateText(day), time);
    if (!start || timeText(start) !== time) throw new Error('Проверьте время / Invalid time');
    return start;
}

export function hasSchedule(text: string) {
    return (
        text.length <= 500 &&
        [dayPattern, clockPattern, afterPattern, repeated, morning].some((p) => p.test(text))
    );
}
function chooseDay(
    word: string | undefined,
    weekdays: boolean,
    clock: RegExpMatchArray | null,
    now: Date,
) {
    let day = relativeDay(word?.toLowerCase(), now);
    if (weekdays) {
        if (clock && wallClock(day, clock) <= now) day = addDays(day, 1);
        while (day.getDay() === 0 || day.getDay() === 6) day = addDays(day, 1);
    }
    return day;
}
function timing(text: string, now: Date) {
    const date = text.match(dayPattern);
    const clock = text.match(clockPattern);
    const wait = text.match(afterPattern);
    const weekdays = repeated.test(text);
    const early = morning.test(text);
    if (!date && !clock && !wait && !weekdays && !early) return;
    if (wait && (clock || date || weekdays || early || minutes(wait) === 0))
        throw new Error('Уточните начало / Ambiguous start');
    const day = chooseDay(date?.[1], weekdays, clock, now);
    let start: Date | undefined;
    if (wait) start = new Date((Math.ceil(+now / 60_000) + minutes(wait)) * 60_000);
    else if (clock) start = wallClock(day, clock);
    if (start && start <= now) throw new Error('Укажите будущее время / Choose a future time');
    const rest = text
        .replace(afterPattern, ' ')
        .replace(clockPattern, ' ')
        .replace(dayPattern, ' ')
        .replace(repeated, ' ')
        .replace(morning, ' ');
    if ([afterPattern, clockPattern, dayPattern].some((p) => p.test(rest)))
        throw new Error('Уточните дату и время / Ambiguous date or time');
    return { start, day: start ? startOfDay(start) : day, early, weekdays, rest };
}

function subjectAndPeople(text: string, ru: boolean) {
    const cleaned = text
        .replace(/^(?:создай|назначь|найди|забронируй|create|schedule|find|book)(?: мне)?\s*/iu, '')
        .trim();
    const parts = cleaned.split(/\s*(?:[—–]|\s-\s|\s(?:чтобы )?(?=обсудить\s|discuss\s))\s*/iu);
    const [before, ...after] = parts;
    const match = before.match(/(?:^|\s)(?:с|со|with)\s+(.+)$/iu);
    const names = match
        ? match[1].split(/\s*(?:[,;]|\sи\s|\sand\s)\s*/iu).map((s) => s.trim())
        : [];
    if (names.some((n) => n.length < 2 || n.length > 100) || names.length > 8)
        throw new Error('Проверьте участников / Check guests');
    const base = before.slice(0, match?.index ?? before.length).trim();
    const meeting = ru ? 'Встреча' : 'Meeting';
    const title = after.join(' — ') || base || (names.length ? meeting : 'Focus Time');
    return { names: [...new Set(names)], title };
}

export function parseMeetingText(query: string, now: Date, ru: boolean) {
    const text = query.trim().replaceAll(/\s+/gu, ' ');
    if (!text || text.length > 500) return;
    const parsed = timing(text, now);
    if (!parsed) return;
    const { day, start, early, weekdays, rest } = parsed;
    const length = rest.match(durationPattern);
    const body = rest.replace(durationPattern, ' ').replaceAll(/\s+/gu, ' ').trim();
    const fallback = /обед|lunch/i.test(body) ? 60 : 30;
    const duration = length ? minutes(length) : fallback;
    if (duration < 15 || duration > 240 || durationPattern.test(body))
        throw new Error('Длительность 15–240 минут / Use 15–240 minutes');
    return { day, start, early, weekdays, duration, ...subjectAndPeople(body, ru) };
}
export type ParsedMeeting = NonNullable<ReturnType<typeof parseMeetingText>>;

export function savedGuests(name: string, groups: ParticipantGroup[]) {
    const key = name.toLowerCase();
    const aliases = new Set(['моей командой', 'my team', 'командой', 'моя команда']);
    const matches = groups.filter(
        (g) =>
            g.name.toLowerCase() === key || (aliases.has(key) && aliases.has(g.name.toLowerCase())),
    );
    if (matches.length === 1) return matches[0].emails;
    if (matches.length > 1 || aliases.has(key))
        throw new Error('Укажите название сохранённой группы / Specify a saved group');
}
