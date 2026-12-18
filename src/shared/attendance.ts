import { emailKey, isEmail } from './email';
import { type EventAttendee } from './types';

export function criticalList(value: unknown) {
    if (!Array.isArray(value) || value.length > 100 || !value.every(isEmail))
        throw new Error('Invalid attendee list');
    return [...new Set(value.map(emailKey))];
}
export function attendance(people: EventAttendee[], keys: string[]) {
    const required = people.filter((p) => p.kind === 'required');
    const count = (status: EventAttendee['response']) =>
        required.filter((p) => p.response === status).length;
    const important = required.filter((p) => p.email && keys.includes(emailKey(p.email)));
    return {
        accepted: count('accepted'),
        declined: count('declined'),
        tentative: count('tentative'),
        pending: count('notResponded'),
        critical: important.filter((p) => p.response === 'declined').length,
        waiting: important.filter(
            (p) => p.response === 'notResponded' || p.response === 'tentative',
        ).length,
    };
}
export function responseText(data: ReturnType<typeof attendance>, ru: boolean) {
    const { accepted, declined, tentative, pending, critical, waiting } = data;
    const labels = ru
        ? ['Приняли', 'Отклонили', 'Под вопросом', 'Нет ответа']
        : ['Yes', 'No', 'Maybe', 'No reply'];
    const counts = [accepted, declined, tentative, pending];
    const warning = critical
        ? `${ru ? 'Отказ ключевых участников' : 'Key attendees declined'} (${critical})`
        : '';
    const unanswered = waiting
        ? `${ru ? 'Нет подтверждения от ключевых' : 'Key attendees unconfirmed'} (${waiting})`
        : '';
    return [warning, unanswered, labels.map((v, i) => `${v} ${counts[i]}`).join(' · ')]
        .filter(Boolean)
        .join('\n');
}
