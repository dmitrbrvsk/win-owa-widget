import { useState } from 'react';

import { DURATIONS } from '../shared/availability';
import { type Dict, type Lang } from '../shared/i18n';
import {
    BUFFER_MINUTES,
    type PreferredTime,
    type SmartPreferences,
    type SmartTimeOption,
} from '../shared/smart-availability';

const labels = {
    ru: {
        title: 'Умный подбор',
        required: 'Обязательные участники',
        optional: 'Необязательные участники',
        optionalHint: 'Необязательные не блокируют слот, но влияют на оценку.',
        buffer: 'Перерыв до и после встречи',
        preferred: 'Предпочтительное время',
        any: 'Любое',
        morning: 'До обеда',
        afternoon: 'После обеда',
        custom: 'Свой интервал',
        from: 'Предпочтительное начало',
        to: 'Предпочтительное окончание',
        invalidTime: 'Окончание предпочтительного интервала должно быть позже начала.',
        lunch: 'Исключить обед 12:00–13:00',
        focus: 'Учитывать локальный Focus Time',
        strict: 'Исключить варианты без данных обязательных',
        hint: 'Буферы проверяются консервативно по шагу Exchange (30 мин). Занятые слоты Exchange всегда учитываются. Предпочтительное время повышает оценку, но не ограничивает поиск. Оценка учитывает буфер и уверенность в обязательных участниках, а не вероятность посещения.',
        groupHint: 'При выборе сохраненной группы все ее участники становятся обязательными.',
        drafts: 'Сначала добавьте введенные адреса клавишей Enter.',
        allRequired: 'обязательные свободны',
        requiredTentative: (who: string) => `обязательные под вопросом: ${who}`,
        requiredUnknown: (who: string) => `нет данных обязательных: ${who}`,
        optionalFree: (free: number, total: number) =>
            `необязательные свободны: ${free} из ${total}`,
        optionalBusy: (who: string) => `необязательные заняты: ${who}`,
        optionalTentative: (who: string) => `необязательные под вопросом: ${who}`,
        optionalUnknown: (who: string) => `нет данных необязательных: ${who}`,
        preferredMatch: 'в предпочтительном интервале',
        outsidePreferred: 'вне предпочтительного интервала',
        lunchConflict: 'пересекает обед',
        score: 'Оценка',
        noOptions: 'Измените длительность, буфер, состав участников или ограничения поиска.',
    },
    en: {
        title: 'Smart scheduling',
        required: 'Required attendees',
        optional: 'Optional attendees',
        optionalHint: 'Optional attendees affect the score but do not block a time.',
        buffer: 'Break before and after the meeting',
        preferred: 'Preferred time',
        any: 'Any time',
        morning: 'Before lunch',
        afternoon: 'After lunch',
        custom: 'Custom interval',
        from: 'Preferred start',
        to: 'Preferred end',
        invalidTime: 'The preferred interval must end after it starts.',
        lunch: 'Exclude lunch 12:00–13:00',
        focus: 'Protect local Focus Time',
        strict: 'Exclude options with unknown required availability',
        hint: 'Buffers are checked conservatively at the Exchange 30-minute resolution. Exchange busy slots always count. Preferred hours increase the score but do not restrict the search. The score includes buffers and mandatory-availability confidence; it is not an attendance probability.',
        groupHint: 'Applying a saved group makes all its attendees required.',
        drafts: 'Add the typed addresses with Enter first.',
        allRequired: 'required attendees are free',
        requiredTentative: (who: string) => `required tentative: ${who}`,
        requiredUnknown: (who: string) => `required unknown: ${who}`,
        optionalFree: (free: number, total: number) => `optional free: ${free} of ${total}`,
        optionalBusy: (who: string) => `optional busy: ${who}`,
        optionalTentative: (who: string) => `optional tentative: ${who}`,
        optionalUnknown: (who: string) => `optional unknown: ${who}`,
        preferredMatch: 'within preferred hours',
        outsidePreferred: 'outside preferred hours',
        lunchConflict: 'overlaps lunch',
        score: 'Score',
        noOptions: 'Adjust duration, buffer, attendees or search constraints.',
    },
};

export const smartLabels = (lang: Lang) => labels[lang];

const timeText = (n: number) =>
    `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const timeMinutes = (v: string) => {
    const [h, m] = v.split(':').map(Number);
    return h * 60 + m;
};

interface Props {
    value: SmartPreferences;
    onChange: (value: SmartPreferences) => void;
    lang: Lang;
    t: Dict;
}

export function SmartAvailabilityControls({ value, onChange, lang, t }: Props) {
    const l = smartLabels(lang);
    const patch = (change: Partial<SmartPreferences>) => onChange({ ...value, ...change });
    const custom = value.preferredTime === 'custom';
    const invalid = custom && value.preferredStart >= value.preferredEnd;
    const checks = [
        { key: 'avoidLunch', text: l.lunch },
        { key: 'protectFocus', text: l.focus },
        { key: 'strictRequired', text: l.strict },
    ] as const;
    return (
        <details className='av-smart-controls'>
            <summary>{l.title}</summary>
            <div className='av-smart-fields'>
                <label className='av-smart-field'>
                    <span>{l.buffer}</span>
                    <select
                        className='field'
                        value={value.bufferMinutes}
                        onChange={(e) => patch({ bufferMinutes: Number(e.target.value) })}
                    >
                        {BUFFER_MINUTES.map((n) => (
                            <option key={n} value={n}>
                                {t.availMinutes(n)}
                            </option>
                        ))}
                    </select>
                </label>
                <label className='av-smart-field'>
                    <span>{l.preferred}</span>
                    <select
                        className='field'
                        value={value.preferredTime}
                        onChange={(e) => patch({ preferredTime: e.target.value as PreferredTime })}
                    >
                        {(['any', 'morning', 'afternoon', 'custom'] as const).map((v) => (
                            <option key={v} value={v}>
                                {l[v]}
                            </option>
                        ))}
                    </select>
                </label>
                {custom && (
                    <div className='av-smart-range'>
                        <label className='av-smart-field'>
                            <span>{l.from}</span>
                            <input
                                type='time'
                                className='field'
                                value={timeText(value.preferredStart)}
                                onChange={(e) => {
                                    if (e.target.value)
                                        patch({ preferredStart: timeMinutes(e.target.value) });
                                }}
                            />
                        </label>
                        <label className='av-smart-field'>
                            <span>{l.to}</span>
                            <input
                                type='time'
                                className='field'
                                value={timeText(value.preferredEnd)}
                                onChange={(e) => {
                                    if (e.target.value)
                                        patch({ preferredEnd: timeMinutes(e.target.value) });
                                }}
                            />
                        </label>
                    </div>
                )}
                <div className='av-smart-checks'>
                    {checks.map(({ key, text }) => (
                        <label key={key}>
                            <input
                                type='checkbox'
                                checked={value[key]}
                                onChange={(e) => patch({ [key]: e.target.checked })}
                            />
                            <span>{text}</span>
                        </label>
                    ))}
                </div>
            </div>
            {invalid && (
                <span className='hint' role='alert'>
                    {l.invalidTime}
                </span>
            )}
            <span className='hint'>{l.hint}</span>
        </details>
    );
}

export function smartOptionReasons(
    o: SmartTimeOption,
    preferred: PreferredTime,
    lang: Lang,
    names: (emails: string[]) => string,
): string[] {
    const l = smartLabels(lang);
    const reasons = [];
    if (!o.tentative.length && !o.unknown.length) reasons.push(l.allRequired);
    if (o.tentative.length) reasons.push(l.requiredTentative(names(o.tentative)));
    if (o.unknown.length) reasons.push(l.requiredUnknown(names(o.unknown)));
    if (o.optionalCount) reasons.push(l.optionalFree(o.optionalFree, o.optionalCount));
    if (o.optionalBusy.length) reasons.push(l.optionalBusy(names(o.optionalBusy)));
    if (o.optionalTentative.length) reasons.push(l.optionalTentative(names(o.optionalTentative)));
    if (o.optionalUnknown.length) reasons.push(l.optionalUnknown(names(o.optionalUnknown)));
    if (preferred !== 'any') reasons.push(o.preferred ? l.preferredMatch : l.outsidePreferred);
    if (o.overLunch) reasons.push(l.lunchConflict);
    return reasons;
}

export function SmartDuration({
    value,
    onChange,
    lang,
    t,
}: {
    value: number;
    onChange: (value: number) => void;
    lang: Lang;
    t: Dict;
}) {
    const [custom, setCustom] = useState(false);
    return (
        <div className='av-smart-field'>
            <label>
                <span className='av-label'>{t.availDuration}</span>
                <select
                    className='field'
                    value={custom ? 'custom' : value}
                    onChange={(e) => {
                        if (e.target.value === 'custom') {
                            setCustom(true);
                            return;
                        }
                        setCustom(false);
                        onChange(Number(e.target.value));
                    }}
                >
                    {DURATIONS.map((n) => (
                        <option key={n} value={n}>
                            {t.availMinutes(n)}
                        </option>
                    ))}
                    <option value='custom'>{lang === 'ru' ? 'Другая…' : 'Custom…'}</option>
                </select>
            </label>
            {custom && (
                <label>
                    <span className='hint'>
                        {lang === 'ru' ? 'Минуты (15–240)' : 'Minutes (15–240)'}
                    </span>
                    <input
                        className='field'
                        type='number'
                        min={15}
                        max={240}
                        step={1}
                        value={value || ''}
                        aria-invalid={!Number.isInteger(value) || value < 15 || value > 240}
                        onChange={(e) => onChange(Number(e.target.value))}
                    />
                </label>
            )}
        </div>
    );
}
