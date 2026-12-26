import { type Snapshot } from '../shared/types';

import { api } from './api';
import { CacheWriteWarning } from './cache-write-warning';
import { ipcMessage, useI18n } from './hooks';
import { Icon } from './icons';

export function CalendarFooter({
    snap,
    setMessage,
}: {
    snap: Snapshot;
    setMessage: (message: string) => void;
}) {
    const { t } = useI18n(snap);
    return (
        <footer className='calendar-footer'>
            <span className='hint'>{t.calendarLoadedHint}</span>
            <span className='grow' />
            {snap.sync.phase === 'error' && (
                <span className='msg bad' role='status'>
                    {snap.sync.error}
                </span>
            )}
            <CacheWriteWarning sync={snap.sync} t={t} />
            {snap.sync.phase === 'syncing' && (
                <span className='hint' role='status'>
                    {t.syncing}
                </span>
            )}
            <button
                type='button'
                className='icon-btn small'
                title={t.refresh}
                aria-label={t.refresh}
                disabled={snap.sync.phase === 'syncing'}
                onClick={() => {
                    void api.syncNow().catch((e) => setMessage(ipcMessage(e)));
                }}
            >
                <Icon name='refresh' />
            </button>
            <span className='ter'>v{snap.version}</span>
        </footer>
    );
}
