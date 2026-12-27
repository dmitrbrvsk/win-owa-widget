import { type Dict, type Lang } from '../shared/i18n';
import {
    fullyAvailable,
    type PreferredTime,
    type SmartTimeOption,
} from '../shared/smart-availability';

import { Alert } from './alert';
import { Icon } from './icons';
import { smartLabels, smartOptionReasons } from './smart-availability-controls';

interface Props {
    t: Dict;
    lang: Lang;
    options: SmartTimeOption[];
    selected: SmartTimeOption | null;
    loaded: boolean;
    failed: boolean;
    loading: boolean;
    hasAttendees: boolean;
    hasDraft: boolean;
    createError: string | null;
    preferred: PreferredTime;
    names: (emails: string[]) => string;
    formatOption: (o: SmartTimeOption) => string;
    onPick: (start: number) => void;
    onCreate: () => void;
    onNextWeek: () => void;
}

export function SmartOptionPanel({
    t,
    lang,
    options,
    selected,
    loaded,
    failed,
    loading,
    hasAttendees,
    hasDraft,
    createError,
    preferred,
    names,
    formatOption,
    onPick,
    onCreate,
    onNextWeek,
}: Props) {
    const l = smartLabels(lang);
    return (
        <aside className='av-side' aria-label={t.availBest}>
            <h2>{t.availBest}</h2>
            {!hasAttendees && <div className='hint sec av-hint'>{t.availNoPeople}</div>}
            {loaded || failed ? (
                options.length === 0 ? (
                    <div className='av-empty'>
                        <div>{t.availNoBest}</div>
                        <div className='hint sec'>{l.noOptions}</div>
                        <button type='button' className='btn compact' onClick={onNextWeek}>
                            {t.availNextWeek}
                        </button>
                    </div>
                ) : (
                    <ol className='av-opts'>
                        {options.map((o) => (
                            <li key={o.start}>
                                <button
                                    type='button'
                                    className={`av-opt${selected?.start === o.start ? ' on' : ''}`}
                                    aria-pressed={selected?.start === o.start}
                                    onClick={() => onPick(o.start)}
                                >
                                    <span className='av-opt-heading'>
                                        <span className='when tnum'>{formatOption(o)}</span>
                                        <span
                                            className='av-score'
                                            aria-label={`${l.score}: ${o.score}/100`}
                                        >
                                            {o.score}/100
                                        </span>
                                    </span>
                                    <span className={`why ${fullyAvailable(o) ? 'ok' : 'warn'}`}>
                                        {smartOptionReasons(o, preferred, lang, names).join('; ')}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ol>
                )
            ) : (
                <div className='av-empty' role='status'>
                    {t.availLoading}
                </div>
            )}
            <div className='av-create'>
                {hasDraft && (
                    <span className='hint' role='status'>
                        {l.drafts}
                    </span>
                )}
                {!selected && options.length > 0 && (
                    <div className='hint sec'>{t.availPickHint}</div>
                )}
                <button
                    type='button'
                    className='btn primary'
                    disabled={!selected || loading || hasDraft}
                    onClick={() => {
                        onCreate();
                    }}
                >
                    <Icon name='calendar' size={15} />
                    {t.availCreate}
                </button>
                {createError && <Alert title={createError} />}
            </div>
        </aside>
    );
}
