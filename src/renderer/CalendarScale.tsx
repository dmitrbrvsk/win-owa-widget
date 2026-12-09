import { type Lang } from '../shared/i18n';
import { type WeekScale } from '../shared/timeline';

export function CalendarScale({
    lang,
    scale,
    onChange,
}: {
    lang: Lang;
    scale: WeekScale;
    onChange: (scale: WeekScale) => void;
}) {
    const ru = lang === 'ru';
    return (
        <label className='calendar-scale'>
            {ru ? 'Масштаб' : 'Scale'}
            <select
                className='field'
                value={scale}
                onChange={({ target: { value } }) => {
                    if (value === 'auto' || value === 'compact' || value === 'large')
                        onChange(value);
                }}
            >
                <option value='auto'>{ru ? 'Авто' : 'Auto'}</option>
                <option value='compact'>{ru ? 'Компактно' : 'Compact'}</option>
                <option value='large'>{ru ? 'Крупно' : 'Large'}</option>
            </select>
        </label>
    );
}
