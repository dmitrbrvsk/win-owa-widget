import { useState } from 'react';

import { duration, localDateText } from '../shared/format';
import { type Dict, type Lang } from '../shared/i18n';
import {
    dateText,
    endsNextDay,
    QUICK_DURATIONS,
    type Slot,
    slotMinutes,
    slotRange,
    withDuration,
    withEnd,
    withStart,
} from '../shared/meetingForm';
import { allDayRange } from '../shared/meetingOptions';

import { type Form } from './createFormState';

export function CreateTimeFields({
    form,
    t,
    lang,
    onSlot,
    onChange,
}: {
    form: Form;
    t: Dict;
    lang: Lang;
    onSlot: (slot: Slot) => void;
    onChange: (patch: Partial<Form>) => void;
}) {
    const [minDate] = useState(() => dateText(new Date()));
    const range = form.isAllDay ? allDayRange(form.slot.date, form.lastDate) : slotRange(form.slot);
    const minutes = slotMinutes(form.slot);
    const lengthText = minutes ? duration(minutes, t) : '';
    let endText = '';
    if (range && form.slot.extraDays)
        endText = ` · ${lang === 'ru' ? 'до' : 'until'} ${localDateText(range.end, lang, 'dayMonthLong')}`;
    else if (endsNextDay(form.slot)) endText = ` · ${t.endsNextDay}`;
    return (
        <div className='form-row'>
            <span className='form-label'>{t.fieldWhen}</span>
            <div className='when'>
                <div className={form.isAllDay ? 'date-range' : 'when-inputs'}>
                    <label>
                        {form.isAllDay && (lang === 'ru' ? 'Дата начала' : 'Start date')}
                        <input
                            type='date'
                            className='field date'
                            aria-label={form.isAllDay ? undefined : t.fieldDate}
                            value={form.slot.date}
                            min={minDate}
                            onChange={(e) =>
                                e.target.value &&
                                onChange({
                                    slot: { ...form.slot, date: e.target.value },
                                    lastDate:
                                        form.lastDate.localeCompare(e.target.value) < 0
                                            ? e.target.value
                                            : form.lastDate,
                                })
                            }
                        />
                    </label>
                    {!form.isAllDay && (
                        <div className='time-range'>
                            <input
                                type='time'
                                className='field time'
                                aria-label={t.timeStart}
                                value={form.slot.start}
                                onChange={(e) => onSlot(withStart(form.slot, e.target.value))}
                            />
                            <span className='sec' aria-hidden='true'>
                                –
                            </span>
                            <input
                                type='time'
                                className='field time'
                                aria-label={t.timeEnd}
                                value={form.slot.end}
                                onChange={(e) => onSlot(withEnd(form.slot, e.target.value))}
                            />
                        </div>
                    )}
                    {form.isAllDay && (
                        <label>
                            {lang === 'ru' ? 'По дату включительно' : 'Through date (inclusive)'}
                            <input
                                type='date'
                                className='field date'
                                value={form.lastDate}
                                min={form.slot.date}
                                onChange={(e) => onChange({ lastDate: e.target.value })}
                            />
                        </label>
                    )}
                </div>
                {!form.isAllDay && (
                    <div className='when-extra'>
                        <div className='quick'>
                            {QUICK_DURATIONS.map((m) => (
                                <button
                                    type='button'
                                    key={m}
                                    className={`btn compact${minutes === m ? ' on' : ''}`}
                                    title={t.quickDurationTitle(m)}
                                    onClick={() => onSlot(withDuration(form.slot, m))}
                                >
                                    {t.quickDuration(m)}
                                </button>
                            ))}
                        </div>
                        <span
                            className={`msg${range ? ' sec' : ' bad'}`}
                            role={range ? undefined : 'alert'}
                        >
                            {range ? `${lengthText}${endText}` : t.timeInvalid}
                        </span>
                    </div>
                )}
            </div>
        </div>
    );
}
