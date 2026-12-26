import { attendance, responseText } from '../shared/attendance';
import { emailKey, isEmail } from '../shared/email';
import { type MeetingExtras } from '../shared/meeting-extras';
import { type EventAttendee } from '../shared/types';

export function AttendanceControls({
    people,
    ru,
    data,
    patch,
}: {
    people: EventAttendee[];
    ru: boolean;
    data: MeetingExtras;
    patch: (p: Partial<MeetingExtras>) => void;
}) {
    const required = people.filter((p) => p.kind === 'required');
    if (!required.length) return null;
    const keys = data.trackReplies ?? [];
    return (
        <div className='schedule-block'>
            <p style={{ whiteSpace: 'pre-line' }}>{responseText(attendance(required, keys), ru)}</p>
            <label className='extra-check'>
                <input
                    type='checkbox'
                    checked={!!data.trackReplies}
                    onChange={(e) => patch({ trackReplies: e.target.checked ? [] : undefined })}
                />
                {ru
                    ? 'За час проверить ответы обязательных участников'
                    : 'Check required replies one hour before'}
            </label>
            {data.trackReplies && (
                <div>
                    <div className='hint'>
                        {ru
                            ? 'Отметьте ключевых участников и сохраните изменения'
                            : 'Mark key attendees, then save locally'}
                    </div>
                    {[...new Map(required.map((p) => [p.email?.toLowerCase(), p])).values()].map(
                        (p) => {
                            if (!isEmail(p.email)) return null;
                            const id = emailKey(p.email);
                            return (
                                <label key={id} className='extra-check'>
                                    <input
                                        type='checkbox'
                                        checked={keys.includes(id)}
                                        onChange={(e) =>
                                            patch({
                                                trackReplies: e.target.checked
                                                    ? [...keys, id]
                                                    : keys.filter((v) => v !== id),
                                            })
                                        }
                                    />
                                    <span className='nowrap' title={id}>
                                        {p.name || id}
                                    </span>
                                </label>
                            );
                        },
                    )}
                </div>
            )}
        </div>
    );
}
