import { type FindTimeRequest } from '../shared/find-time';

export const leftOut = (count: number, en: boolean) =>
    en ? `${count} more people were not added` : `Ещё участников не добавлено: ${count}`;

/** What the search took from the letter, and whom it did not. */
export function FindTimeNote({ request, en }: { request: FindTimeRequest; en: boolean }) {
    const { title, left, hidden } = request;
    const notes = [
        title && `${en ? 'Subject' : 'Тема'}: ${title}`,
        left > 0 && leftOut(left, en),
        hidden &&
            (en
                ? 'The letter does not list all its recipients'
                : 'В письме показаны не все получатели'),
    ].filter(Boolean);
    return (
        <div className='av-letter hint'>
            {notes.map((note) => (
                <div key={String(note)}>{note}</div>
            ))}
        </div>
    );
}
