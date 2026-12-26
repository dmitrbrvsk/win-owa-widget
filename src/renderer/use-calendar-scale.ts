import { useLayoutEffect, useRef, useState } from 'react';

import { scaleWeekScroll, weekHourPixels, type WeekScale } from '../shared/timeline';

export function useCalendarScale<T extends HTMLElement>(
    hours: number,
    mode: WeekScale,
    minimum: number,
    inset = 0,
    enabled = true,
) {
    const scroll = useRef<T>(null);
    const header = useRef<HTMLDivElement>(null);
    const nextScroll = useRef<number | null>(null);
    const [hourPx, setHourPx] = useState(() => weekHourPixels(0, 0, hours, mode, minimum));

    useLayoutEffect(() => {
        const pane = scroll.current;
        const head = header.current;
        if (!pane || !enabled) return;
        if (nextScroll.current !== null) {
            pane.scrollTop = nextScroll.current;
            nextScroll.current = null;
        }
        const resize = () => {
            const next = weekHourPixels(
                pane.clientHeight,
                (head?.offsetHeight ?? 0) + inset,
                hours,
                mode,
                minimum,
            );
            if (next === hourPx) return;
            nextScroll.current = scaleWeekScroll(pane.scrollTop, hourPx, next);
            setHourPx(next);
        };
        const observer = new ResizeObserver(resize);
        observer.observe(pane);
        if (head) observer.observe(head);
        resize();
        return () => observer.disconnect();
    }, [enabled, hours, hourPx, inset, minimum, mode]);

    return { scroll, header, hourPx };
}
