import { type Dict } from '../shared/i18n';

export function TimeRangeFields({
    t,
    start,
    end,
    onStart,
    onEnd,
}: {
    t: Dict;
    start: string;
    end: string;
    onStart: (value: string) => void;
    onEnd: (value: string) => void;
}) {
    return (
        <div className='time-range'>
            <input
                type='time'
                className='field time'
                aria-label={t.timeStart}
                value={start}
                onChange={(e) => onStart(e.target.value)}
            />
            <span className='sec' aria-hidden='true'>
                –
            </span>
            <input
                type='time'
                className='field time'
                aria-label={t.timeEnd}
                value={end}
                onChange={(e) => onEnd(e.target.value)}
            />
        </div>
    );
}
