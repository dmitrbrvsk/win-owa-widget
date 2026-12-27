import { type Lang } from '../shared/i18n';
import { SHOW_AS, type ShowAs, showAsLabel } from '../shared/meeting-options';

interface Options {
    title: string;
    isAllDay: boolean;
    lastDate: string;
    showAs: ShowAs;
    isPrivate: boolean;
}
export function MeetingOptionsFields({
    value,
    date,
    lang,
    onChange,
}: {
    value: Options;
    date: string;
    lang: Lang;
    onChange: (patch: Partial<Options>) => void;
}) {
    return (
        // Rarely changed, so folded; opened when the meeting already differs from the usual.
        <details className='create-more' open={value.showAs !== 'busy' || value.isPrivate}>
            <summary>
                {lang === 'ru'
                    ? 'Тип события, занятость, приватность'
                    : 'Event type, availability, privacy'}
            </summary>
            <div className='form-row'>
                <span className='form-label'>{lang === 'ru' ? 'Тип события' : 'Event type'}</span>
                <div className='quick'>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() =>
                            onChange({
                                title: value.title || (lang === 'ru' ? 'Отпуск' : 'Vacation'),
                                isAllDay: true,
                                lastDate: date,
                                showAs: 'oof',
                            })
                        }
                    >
                        {lang === 'ru' ? 'Отпуск / отгул' : 'Time off'}
                    </button>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() =>
                            onChange({
                                title: value.title || (lang === 'ru' ? 'Обед' : 'Lunch'),
                                isAllDay: false,
                                showAs: 'busy',
                            })
                        }
                    >
                        {lang === 'ru' ? 'Обед' : 'Lunch'}
                    </button>
                </div>
            </div>
            <div className='form-row'>
                <span className='form-label'>{lang === 'ru' ? 'Занятость' : 'Show as'}</span>
                <div className='when-inputs'>
                    <select
                        className='field'
                        aria-label={lang === 'ru' ? 'Статус занятости' : 'Availability status'}
                        value={value.showAs}
                        onChange={(e) => onChange({ showAs: e.target.value as ShowAs })}
                    >
                        {SHOW_AS.map((status) => (
                            <option key={status} value={status}>
                                {showAsLabel(status, lang)}
                            </option>
                        ))}
                    </select>
                    <label>
                        <input
                            type='checkbox'
                            checked={value.isPrivate}
                            onChange={(e) => onChange({ isPrivate: e.target.checked })}
                        />{' '}
                        {lang === 'ru' ? 'Личное в Exchange' : 'Private in Exchange'}
                    </label>
                </div>
            </div>
        </details>
    );
}
