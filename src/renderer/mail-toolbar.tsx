import { Fragment, useState } from 'react';

import { type Snapshot } from '../shared/types';

import { AccountPicker } from './account-controls';
import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';

export function MailToolbar({
    snap,
    en,
    composing,
    loading,
    onRefresh,
    onNew,
}: {
    snap: Snapshot;
    en: boolean;
    composing: boolean;
    loading: boolean;
    onRefresh: () => void;
    onNew: () => void;
}) {
    const [error, setError] = useState('');
    return (
        <Fragment>
            <header className='mail-toolbar'>
                <h1>
                    <Icon name='mail' /> {en ? 'Mail' : 'Почта'}
                </h1>
                <AccountPicker snap={snap} fixed={composing} />
                <div className='mail-actions'>
                    <button
                        type='button'
                        className='btn'
                        onClick={() => {
                            void api.openCalendar().catch((e) => setError(ipcMessage(e)));
                        }}
                    >
                        {en ? 'Calendar' : 'Календарь'}
                    </button>
                    <button
                        type='button'
                        className='btn'
                        onClick={onRefresh}
                        disabled={composing || loading}
                    >
                        {en ? 'Refresh' : 'Обновить'}
                    </button>
                    <button
                        type='button'
                        className='btn primary'
                        disabled={composing}
                        onClick={onNew}
                    >
                        {en ? 'New email' : 'Написать'}
                    </button>
                </div>
            </header>
            {error && (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            )}
        </Fragment>
    );
}
