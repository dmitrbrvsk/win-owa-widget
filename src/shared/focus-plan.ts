import { weekStart } from './availability';
import { MAX_FOCUS_BLOCKS } from './calendar-planning';
import { type CreateMeetingInput } from './types';
import { parseCreateMeeting } from './validate';

export function parseFocusPlan(raw: unknown, now = new Date()): CreateMeetingInput[] {
    if (
        !raw ||
        typeof raw !== 'object' ||
        !('slots' in raw) ||
        !Array.isArray(raw.slots) ||
        !raw.slots.length ||
        raw.slots.length > MAX_FOCUS_BLOCKS
    )
        throw new Error('Выберите от 1 до 5 блоков');
    const plan = raw.slots
        .map((slot: unknown) => {
            if (!slot || typeof slot !== 'object' || !('start' in slot) || !('end' in slot))
                throw new Error('Недопустимый блок');
            const meeting = parseCreateMeeting(
                {
                    title: 'Focus Time',
                    start: slot.start,
                    end: slot.end,
                    requiredAttendees: [],
                    optionalAttendees: [],
                    location: '',
                    body: '',
                    recurrence: { kind: 'none' },
                    showAs: 'busy',
                    isPrivate: true,
                },
                now,
            );
            const start = new Date(meeting.start);
            const minutes = (Date.parse(meeting.end) - start.getTime()) / 60_000;
            if (
                start <= now ||
                start.getDay() === 0 ||
                start.getDay() === 6 ||
                ![30, 60, 90, 120].includes(minutes)
            )
                throw new Error(
                    'Выберите будущий рабочий день и длительность 30, 60, 90 или 120 минут',
                );
            if (new Date(meeting.end).toDateString() !== start.toDateString())
                throw new Error('Блок должен закончиться в тот же день');
            return meeting;
        })
        .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const week = weekStart(new Date(plan[0].start)).getTime();
    for (let i = 0; i < plan.length; i++) {
        if (
            weekStart(new Date(plan[i].start)).getTime() !== week ||
            (i > 0 && Date.parse(plan[i].start) < Date.parse(plan[i - 1].end))
        )
            throw new Error('Блоки одной недели не должны пересекаться');
    }
    return plan;
}
