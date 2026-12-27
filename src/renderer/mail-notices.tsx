import { Fragment } from 'react';

/** Messages of the whole window: the demo mark, the outcome of an action and its undo. */
export function MailNotices({
    demo,
    en,
    notice,
    error,
    undo,
    busy,
}: {
    demo: boolean;
    en: boolean;
    notice: string;
    error: string;
    undo?: () => Promise<void>;
    busy: boolean;
}) {
    return (
        <Fragment>
            {demo && (
                <p className='mail-demo'>
                    {en
                        ? 'Demo · Fictional mail. Nothing is sent.'
                        : 'Демо · Вымышленные письма. Отправка отключена.'}
                </p>
            )}
            {notice && (
                <div className='mail-notice'>
                    <p className='msg ok' role='status'>
                        {notice}
                    </p>
                    {undo && (
                        <button
                            type='button'
                            className='btn compact'
                            disabled={busy}
                            onClick={() => {
                                void undo();
                            }}
                        >
                            {en ? 'Undo' : 'Отменить'}
                        </button>
                    )}
                </div>
            )}
            {error && (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            )}
        </Fragment>
    );
}
