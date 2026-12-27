import { NumberField } from './number-field';

/** One reminder rule: whether it applies at all, and how many minutes ahead. */
export function ReminderRule({
    label,
    value,
    fallback,
    onChange,
}: {
    label: string;
    /** Minutes before the meeting; a negative value switches the rule off. */
    value: number;
    /** Minutes a rule starts with when it is switched back on. */
    fallback: number;
    onChange: (value: number) => void;
}) {
    const on = value >= 0;
    return (
        <div className='extra-field' data-setting={label}>
            <label className='extra-check'>
                <input
                    type='checkbox'
                    checked={on}
                    onChange={(e) => onChange(e.target.checked ? fallback : -1)}
                />
                {label}
            </label>
            <NumberField
                aria-label={label}
                min={0}
                max={60}
                disabled={!on}
                value={on ? value : fallback}
                onChange={onChange}
            />
        </div>
    );
}
