import { type ReactNode, useEffect, useRef } from 'react';

export function ScheduleDialog({
    title,
    children,
    close,
}: {
    title: string;
    children: ReactNode;
    close: () => void;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const el = ref.current;
        el?.showModal();
        return () => el?.close();
    }, []);
    return (
        <dialog
            aria-label={title}
            ref={ref}
            onCancel={(e) => {
                e.preventDefault();
                close();
            }}
            className='schedule-dialog'
        >
            <div className='schedule-line'>
                <h2 className='grow'>{title}</h2>
                <button
                    type='button'
                    className='icon-btn'
                    onClick={close}
                    aria-label='Закрыть / Close'
                >
                    ×
                </button>
            </div>
            {children}
        </dialog>
    );
}
