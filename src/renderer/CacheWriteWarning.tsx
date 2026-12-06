import { type Dict } from '../shared/i18n';
import { type SyncState } from '../shared/types';

import { Icon } from './icons';

export function CacheWriteWarning({
    sync,
    t,
    compact = false,
}: {
    sync: SyncState;
    t: Dict;
    compact?: boolean;
}) {
    if (!sync.cacheWriteFailed) return null;
    const message = t.cacheWriteFailed;
    return compact ? (
        <span title={message} role='img' aria-label={message}>
            <Icon name='warning' size={14} />
        </span>
    ) : (
        <span className='msg bad' role='status'>
            {message}
        </span>
    );
}
