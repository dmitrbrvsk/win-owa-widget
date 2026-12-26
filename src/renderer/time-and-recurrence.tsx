import { type RecurrenceKind } from '../shared/types';
import { MAX_OCCURRENCES } from '../shared/validate';

import { REPEATS } from './create-form-state';
import { CreateTimeFields } from './create-time-fields';
import { MeetingOptionsFields } from './meeting-options-fields';
import { NumberField } from './number-field';
import { type useCreate } from './use-create';

export function TimeAndRecurrence({
    form,
    lang,
    patch,
    t,
    patchSlot,
}: ReturnType<typeof useCreate>['timeAndRecurrence']) {
    return (
        <>
            <MeetingOptionsFields value={form} date={form.slot.date} lang={lang} onChange={patch} />
            <CreateTimeFields form={form} t={t} lang={lang} onSlot={patchSlot} onChange={patch} />
            {/* A series is only offered for a new meeting: changing one occurrence of an existing series
              is a different request, and offering it here would promise something the window cannot do. */}
            {!form.editId && (
                <div className='form-row'>
                    <span className='form-label'>{t.fieldRepeat}</span>
                    <div className='repeat'>
                        <select
                            className='field'
                            aria-label={t.fieldRepeat}
                            value={form.repeat}
                            onChange={(e) => patch({ repeat: e.target.value as RecurrenceKind })}
                        >
                            {REPEATS.map((r) => (
                                <option key={r} value={r}>
                                    {t.repeatName(r, new Date(`${form.slot.date}T12:00:00`))}
                                </option>
                            ))}
                        </select>
                        {form.repeat !== 'none' && (
                            <div className='repeat-end'>
                                <select
                                    className='field'
                                    aria-label={t.repeatEnds}
                                    value={form.endKind}
                                    onChange={(e) =>
                                        patch({
                                            endKind: e.target.value as 'count' | 'until',
                                        })
                                    }
                                >
                                    <option value='count'>{t.repeatTimes}</option>
                                    <option value='until'>{t.repeatUntil}</option>
                                </select>
                                {form.endKind === 'count' ? (
                                    <NumberField
                                        className='repeat-count'
                                        min={1}
                                        max={MAX_OCCURRENCES}
                                        aria-label={t.repeatTimes}
                                        value={form.count}
                                        onChange={(count) => patch({ count })}
                                    />
                                ) : (
                                    <input
                                        type='date'
                                        className='field date'
                                        aria-label={t.repeatUntil}
                                        min={form.slot.date}
                                        value={form.until}
                                        onChange={(e) =>
                                            e.target.value && patch({ until: e.target.value })
                                        }
                                    />
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
            {form.editId && form.editRecurring && (
                <div className='form-row tight'>
                    <span className='form-label' />
                    <span className='hint'>{t.editSeriesHint}</span>
                </div>
            )}
        </>
    );
}
