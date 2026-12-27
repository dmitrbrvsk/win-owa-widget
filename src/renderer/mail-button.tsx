import { Fragment, useState } from 'react';

import { mailAvailable } from '../shared/mail-target';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { Icon } from './icons';

export function MailButton({ snap }: { snap: Snapshot }) {
    const { lang } = useI18n(snap);
    const [error, setError] = useState('');
    if (!mailAvailable(snap.settings)) return null;
    const label = lang === 'en' ? 'Mail' : 'Почта';
    return (
        <Fragment>
            <button
                type='button'
                className='icon-btn'
                title={label}
                aria-label={label}
                onClick={() => {
                    setError('');
                    void api.openMail().catch((e) => setError(ipcMessage(e)));
                }}
            >
                <Icon name='inbox' />
            </button>
            {error && (
                <span className='msg bad' role='alert'>
                    {error}
                </span>
            )}
        </Fragment>
    );
}
