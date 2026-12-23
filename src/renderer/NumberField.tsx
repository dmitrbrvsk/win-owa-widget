import { useState } from 'react';

/**
 * A whole number typed by hand. What is being typed ("-", an empty field) stays on screen as it is
 * and is not a value yet; leaving the field shows the last value again.
 */
export function NumberField({
    value,
    min,
    max,
    onChange,
    className,
    ...input
}: {
    value: number;
    min: number;
    max: number;
    onChange: (value: number) => void;
    className?: string;
    disabled?: boolean;
    'aria-label'?: string;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <input
            {...input}
            type='number'
            className={className ? `field ${className}` : 'field'}
            min={min}
            max={max}
            value={draft ?? value}
            onChange={(e) => {
                const text = e.target.value;
                setDraft(text);
                const number = Math.trunc(Number(text));
                if (text.trim() && Number.isFinite(number))
                    onChange(Math.min(max, Math.max(min, number)));
            }}
            onBlur={() => setDraft(null)}
        />
    );
}
