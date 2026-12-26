import { type MeetingInsights } from '../shared/meeting-insights';
import { type MeetingStats } from '../shared/stats';

export function InsightRecommendations({
    stats,
    insights,
    recurringPercent,
    ru,
}: {
    stats: MeetingStats;
    insights: MeetingInsights;
    recurringPercent: number;
    ru: boolean;
}) {
    const messages: string[] = [];
    if (stats.shareOfWork >= 0.6)
        messages.push(
            ru
                ? 'Встречи занимают не менее 60% рабочих часов. Попробуйте выделить блоки Focus Time.'
                : 'Meetings occupy at least 60% of work hours. Consider reserving focus blocks.',
        );
    if (insights.daysWithoutFocus)
        messages.push(
            ru
                ? `В ${insights.daysWithoutFocus} дн. нет непрерывного окна от часа. Проверьте возможность сократить встречи.`
                : `${insights.daysWithoutFocus} day(s) have no uninterrupted hour. Consider shortening meetings.`,
        );
    if (recurringPercent >= 35)
        messages.push(
            ru
                ? 'Регулярные встречи занимают заметную долю времени. Оцените их частоту и длительность.'
                : 'Recurring meetings take a substantial share of meeting time. Review their frequency and duration.',
        );
    if (insights.shortTransitions)
        messages.push(
            ru
                ? 'Между некоторыми встречами почти нет перерывов. Оставляйте хотя бы 10 минут.'
                : 'Some meetings have almost no break. Try leaving at least 10 minutes.',
        );
    if (insights.outsideWorkMinutes)
        messages.push(
            ru
                ? 'Есть встречи вне рабочих часов. Проверьте, можно ли перенести их в рабочее время.'
                : 'Some meetings fall outside work hours. Consider moving them into working time.',
        );
    if (!messages.length)
        messages.push(
            ru
                ? 'По этому расписанию явных перегрузок не обнаружено.'
                : 'No obvious scheduling overload was detected.',
        );
    return (
        <div className='st-card'>
            <h2>{ru ? 'Рекомендации' : 'Recommendations'}</h2>
            <ul className='insights-recommendations'>
                {messages.map((message) => (
                    <li key={message}>{message}</li>
                ))}
            </ul>
        </div>
    );
}
