// Fluent-style line icons, 24px grid.
import * as React from 'react';

const P: Record<string, React.ReactNode> = {
    paperclip: (
        <path d='m20 11-8.6 8.6a6 6 0 0 1-8.5-8.5l9.4-9.4a4 4 0 0 1 5.7 5.7l-9.4 9.4a2 2 0 0 1-2.8-2.8l8.4-8.4' />
    ),
    external: (
        <path d='M13 4h7v7m0-7L10 14M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4' />
    ),
    // A bolt reads as "quick actions"; a terminal prompt did not.
    command: <path d='M13 3 5 14h6l-1 7 9-11h-6z' />,
    question: <path d='M9 9a3 3 0 1 1 4.4 2.6c-.9.5-1.4 1.2-1.4 2.2V15m0 3.5v.1' />,
    expand: <path d='M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6' />,
    lock: (
        <React.Fragment>
            <rect x='5' y='10' width='14' height='11' rx='2' />
            <path d='M8 10V7a4 4 0 0 1 8 0v3M12 14v3' />
        </React.Fragment>
    ),
    filter: <path d='M4 6h16M7 12h10m-7 6h4' />,
    search: (
        <React.Fragment>
            <circle cx='11' cy='11' r='6.5' />
            <path d='m20 20-4.2-4.2' />
        </React.Fragment>
    ),
    refresh: (
        <React.Fragment>
            <path d='M20 12a8 8 0 1 1-2.4-5.7' />
            <path d='M20 4v5h-5' />
        </React.Fragment>
    ),
    // A cog with teeth: the former circle-with-rays read as a sun, i.e. a theme switch.
    gear: (
        <React.Fragment>
            <path d='M22.0 10.2 L22.0 13.8 L19.5 13.3 L18.2 16.4 L20.4 17.9 L17.9 20.4 L16.4 18.2 L13.3 19.5 L13.8 22.0 L10.2 22.0 L10.7 19.5 L7.6 18.2 L6.1 20.4 L3.6 17.9 L5.8 16.4 L4.5 13.3 L2.0 13.8 L2.0 10.2 L4.5 10.7 L5.8 7.6 L3.6 6.1 L6.1 3.6 L7.6 5.8 L10.7 4.5 L10.2 2.0 L13.8 2.0 L13.3 4.5 L16.4 5.8 L17.9 3.6 L20.4 6.1 L18.2 7.6 L19.5 10.7Z' />
            <circle cx='12' cy='12' r='3.2' />
        </React.Fragment>
    ),
    warning: (
        <React.Fragment>
            <path d='M12 3.5 2.5 20h19L12 3.5Z' />
            <path d='M12 10v4.5M12 17.2h.01' />
        </React.Fragment>
    ),
    chevL: <path d='m15 18-6-6 6-6' />,
    chevR: <path d='m9 18 6-6-6-6' />,
    chevD: <path d='m6 9 6 6 6-6' />,
    chevU: <path d='m6 15 6-6 6 6' />,
    pencil: (
        <React.Fragment>
            <path d='M4 20h4l10-10a2.8 2.8 0 0 0-4-4L4 16v4Z' />
            <path d='M13.5 6.5 17.5 10.5' />
        </React.Fragment>
    ),
    copy: (
        <React.Fragment>
            <rect x='8' y='8' width='12' height='12' rx='2' />
            <path d='M4 16V6a2 2 0 0 1 2-2h10' />
        </React.Fragment>
    ),
    x: <path d='M18 6 6 18M6 6l12 12' />,
    plus: <path d='M12 5v14M5 12h14' />,
    check: <path d='M20 6 9 17l-5-5' />,
    calendar: (
        <React.Fragment>
            <rect x='3.5' y='5' width='17' height='15.5' rx='2.5' />
            <path d='M3.5 10h17M8 3v4M16 3v4' />
        </React.Fragment>
    ),
    // A calendar with a small clock: "find a time".
    findTime: (
        <React.Fragment>
            <path d='M20.5 11V7.5A2.5 2.5 0 0 0 18 5H6a2.5 2.5 0 0 0-2.5 2.5V18A2.5 2.5 0 0 0 6 20.5h5' />
            <path d='M3.5 10h17M8 3v4M16 3v4' />
            <circle cx='17' cy='17' r='4.2' />
            <path d='M17 14.9V17l1.4.9' />
        </React.Fragment>
    ),
    clock: (
        <React.Fragment>
            <circle cx='12' cy='12' r='9' />
            <path d='M12 7v5l3 2' />
        </React.Fragment>
    ),
    chart: (
        <React.Fragment>
            <path d='M3.5 20.5h17' />
            <path d='M6.5 20.5V13M11.5 20.5V8M16.5 20.5v-5.5' />
        </React.Fragment>
    ),
    inbox: (
        <React.Fragment>
            <path d='M3 13 6 5h12l3 8v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z' />
            <path d='M3 13h5l2 3h4l2-3h5' />
        </React.Fragment>
    ),
    flag: <path d='M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0' />,
    trash: <path d='M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3' />,
    reply: <path d='M9 7 4 12l5 5m-5-5h9a7 7 0 0 1 7 7' />,
    'reply-all': <path d='m7 7-5 5 5 5m5-10-5 5 5 5m-5-5h8a7 7 0 0 1 7 7' />,
    forward: <path d='m15 7 5 5-5 5m5-5h-9a7 7 0 0 0-7 7' />,
    mail: (
        <React.Fragment>
            <rect x='3' y='5.5' width='18' height='13' rx='2' />
            <path d='m3.5 7.5 8.5 6 8.5-6' />
        </React.Fragment>
    ),
    pin: (
        <React.Fragment>
            <path d='M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z' />
            <circle cx='12' cy='10' r='2.5' />
        </React.Fragment>
    ),
    person: (
        <React.Fragment>
            <circle cx='12' cy='8' r='4' />
            <path d='M4.5 20.5a7.5 7.5 0 0 1 15 0' />
        </React.Fragment>
    ),
    people: (
        <React.Fragment>
            <circle cx='9' cy='8' r='3.5' />
            <path d='M2.5 20a6.5 6.5 0 0 1 13 0' />
            <path d='M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8' />
        </React.Fragment>
    ),
    repeat: (
        <React.Fragment>
            <path d='M17 2.5 20.5 6 17 9.5' />
            <path d='M3.5 11V9.5A3.5 3.5 0 0 1 7 6h13.5' />
            <path d='M7 21.5 3.5 18 7 14.5' />
            <path d='M20.5 13v1.5A3.5 3.5 0 0 1 17 18H3.5' />
        </React.Fragment>
    ),
    wifiOff: (
        <path d='M3 3l18 18M8.5 16.4a5 5 0 0 1 7 0M5 12.8a10 10 0 0 1 4.6-2.5M19 12.8a10 10 0 0 0-2.4-1.8M2 8.8a15 15 0 0 1 4.4-2.7M22 8.8a15 15 0 0 0-10-3.7M12 20h.01' />
    ),
    bell: (
        <React.Fragment>
            <path d='M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9' />
            <path d='M10.3 21a1.9 1.9 0 0 0 3.4 0' />
        </React.Fragment>
    ),
    link: (
        <React.Fragment>
            <path d='M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5' />
            <path d='M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5' />
        </React.Fragment>
    ),
};

const FILLED: Record<string, React.ReactNode> = {
    video: (
        <React.Fragment>
            <rect x='2' y='6' width='13' height='12' rx='3' />
            <path d='m16.5 10.2 5.5-3.2v10l-5.5-3.2Z' />
        </React.Fragment>
    ),
    joinCircle: (
        <React.Fragment>
            <circle cx='12' cy='12' r='10.5' />
            <path
                d='M7 12h9.5M12.5 7.5 17 12l-4.5 4.5'
                fill='none'
                stroke='var(--jc,#fff)'
                strokeWidth='2.2'
                strokeLinecap='round'
                strokeLinejoin='round'
            />
        </React.Fragment>
    ),
    dot: <circle cx='12' cy='12' r='5' />,
};

export function Icon({
    name,
    size = 16,
    color = 'currentColor',
    weight = 1.8,
}: {
    name: string;
    size?: number;
    color?: string;
    weight?: number;
}) {
    const filled = Object.hasOwn(FILLED, name) ? FILLED[name] : undefined;
    const outline = Object.hasOwn(P, name) ? P[name] : undefined;
    return (
        <svg
            className='ico'
            width={size}
            height={size}
            viewBox='0 0 24 24'
            fill={filled ? color : 'none'}
            stroke={filled ? undefined : color}
            strokeWidth={weight}
            strokeLinecap='round'
            strokeLinejoin='round'
            aria-hidden='true'
        >
            {filled ?? outline ?? null}
        </svg>
    );
}

export function FileMarker({ show, label }: { show?: boolean; label: string }) {
    return show ? (
        <span className='file-marker' aria-label={label}>
            <Icon name='paperclip' size={12} />
        </span>
    ) : null;
}
