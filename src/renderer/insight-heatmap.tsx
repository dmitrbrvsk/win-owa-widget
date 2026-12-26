export function Heatmap({ values, ru }: { values: number[][]; ru: boolean }) {
    const hours = Array.from({ length: 24 }, (_, hour) => hour);
    const days = ru
        ? ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
        : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    return (
        <div className='heatmap-scroll'>
            <div
                className='heatmap'
                role='table'
                aria-label={ru ? 'Загруженность по часам' : 'Hourly occupancy'}
            >
                <div className='heatmap-row' role='row'>
                    <span role='columnheader' className='hint'>
                        {ru ? 'День' : 'Day'}
                    </span>
                    {hours.map((hour) => (
                        <span
                            key={hour}
                            role='columnheader'
                            className='hint'
                            aria-label={`${hour}:00`}
                        >
                            {hour % 2 === 0 ? hour : ''}
                        </span>
                    ))}
                </div>
                {values.map((row, d) => (
                    <div className='heatmap-row' role='row' key={days[d]}>
                        <span role='rowheader' className='hint'>
                            {days[d]}
                        </span>
                        {hours.map((hour) => {
                            const pct = row[hour];
                            return (
                                <span
                                    key={hour}
                                    role='cell'
                                    className='heatmap-cell'
                                    style={{
                                        background: pct
                                            ? `color-mix(in srgb, var(--accent) ${Math.max(12, pct)}%, var(--surface))`
                                            : 'var(--line)',
                                    }}
                                    aria-label={`${days[d]} ${hour}:00 · ${pct}%`}
                                    title={`${days[d]} ${hour}:00 · ${pct}%`}
                                />
                            );
                        })}
                    </div>
                ))}
            </div>
        </div>
    );
}
