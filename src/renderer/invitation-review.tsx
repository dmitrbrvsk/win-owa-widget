import { useCallback, useEffect, useRef, useState } from 'react';

import { CHECKS, type Rules } from '../shared/invitation-checks';

import { ScheduleDialog } from './schedule-dialog';

export function CheckControls({
    value,
    save,
    ru,
}: {
    value?: Rules;
    save: (v: Rules) => void;
    ru: boolean;
}) {
    const rules = value ?? { disabled: [], domains: '' };
    const checksLabel = ru ? 'Проверки перед отправкой' : 'Invitation checks';
    const domainLabel = ru
        ? 'Внутренние почтовые домены через запятую'
        : 'Internal mail domains, separated by commas';
    const labels = ru
        ? [
              'Повестка',
              'Место или ссылка',
              'Рабочие часы',
              'Внешние адреса',
              'Занятость участников в Exchange',
          ]
        : [
              'Agenda',
              'Location or meeting link',
              'Working hours',
              'External recipients',
              'Exchange availability',
          ];
    return (
        <details className='productivity-card'>
            <summary data-setting={checksLabel}>{checksLabel}</summary>
            {CHECKS.map((check, index) => (
                <label className='extra-check' key={check} data-setting={labels[index]}>
                    <input
                        type='checkbox'
                        checked={!rules.disabled.includes(check)}
                        onChange={(e) =>
                            save({
                                ...rules,
                                disabled: e.target.checked
                                    ? rules.disabled.filter((c) => c !== check)
                                    : [...rules.disabled, check],
                            })
                        }
                    />
                    {labels[index]}
                </label>
            ))}
            <label data-setting={domainLabel}>
                {domainLabel}
                <input
                    className='field wide'
                    value={rules.domains}
                    maxLength={500}
                    placeholder='company.ru, example.org'
                    onChange={(e) => save({ ...rules, domains: e.target.value })}
                />
            </label>
        </details>
    );
}

export function useInvitationReview(ru: boolean, scope?: string) {
    const [warnings, setWarnings] = useState<string[]>([]);
    const resolve = useRef<((accepted: boolean) => void) | undefined>(undefined);
    const finish = useCallback((accepted: boolean) => {
        resolve.current?.(accepted);
        resolve.current = undefined;
        setWarnings([]);
    }, []);
    useEffect(
        () => () => {
            resolve.current?.(false);
            resolve.current = undefined;
        },
        [scope],
    );
    const ask = useCallback(
        (issues: string[]) =>
            new Promise<boolean>((done) => {
                resolve.current = done;
                setWarnings(issues);
            }),
        [],
    );
    const dialog =
        warnings.length > 0 ? (
            <ScheduleDialog
                title={ru ? 'Проверка приглашения' : 'Review invitation'}
                close={() => finish(false)}
            >
                {warnings.map((issue) => (
                    <p className='schedule-block' key={issue}>
                        {issue}
                    </p>
                ))}
                <p className='hint'>
                    {ru
                        ? 'Проверяется первый интервал. При редактировании текущая встреча может учитываться в занятости.'
                        : 'Only the first interval is checked. An existing event can appear as busy when editing.'}
                </p>
                <div className='schedule-line'>
                    <button type='button' className='btn primary' onClick={() => finish(false)}>
                        {ru ? 'Вернуться к встрече' : 'Back to draft'}
                    </button>
                    <button type='button' className='btn' onClick={() => finish(true)}>
                        {ru ? 'Перейти к подтверждению' : 'Continue to confirmation'}
                    </button>
                </div>
            </ScheduleDialog>
        ) : null;
    return { ask, dialog, finish };
}
