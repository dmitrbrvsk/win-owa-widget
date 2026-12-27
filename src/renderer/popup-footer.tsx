import * as React from 'react';

import { calendarDateValue } from '../shared/calendar';
import { duration } from '../shared/format';

import { api } from './api';
import { CacheWriteWarning } from './cache-write-warning';
import { ipcMessage } from './hooks';
import { Icon } from './icons';
import { type usePopup } from './use-popup';

export function PopupFooter({
    sync,
    t,
    snap,
    toast,
    day,
    ago,
}: ReturnType<typeof usePopup>['popupFooter']) {
    const synced =
        ago === undefined ? undefined : ago < 1 ? t.syncedJustNow : t.syncedAgo(duration(ago, t));
    return (
        <div className={`foot${sync.phase === 'error' ? ' err' : ''}`}>
            <button
                type='button'
                className='icon-btn small'
                title={t.privacyOn}
                aria-label={t.privacyOn}
                onClick={() => {
                    void api.setPrivacyMode(true).catch((e) => toast(ipcMessage(e)));
                }}
            >
                <Icon name='lock' size={14} />
            </button>
            <button
                type='button'
                className='icon-btn small'
                title={t.calendarExpand}
                aria-label={t.calendarExpand}
                onClick={() => {
                    void api
                        .openCalendar({ day: calendarDateValue(day) })
                        .catch((e) => toast(ipcMessage(e)));
                }}
            >
                <Icon name='expand' size={14} />
            </button>
            <CacheWriteWarning sync={sync} t={t} compact={true} />
            {sync.phase === 'syncing' && (
                <React.Fragment>
                    <span className='spin' />
                    <span>{t.syncing}</span>
                </React.Fragment>
            )}
            {sync.phase === 'notConfigured' && (
                <React.Fragment>
                    <span className='grow'>{t.notConfigured}</span>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() => {
                            void api.openSettings();
                        }}
                    >
                        {t.openSettings}
                    </button>
                </React.Fragment>
            )}
            {sync.phase === 'error' && (
                <React.Fragment>
                    <Icon name={sync.errorKind === 'network' ? 'wifiOff' : 'warning'} size={14} />
                    <span className='grow'>
                        <span className='clamp-2' title={sync.error}>
                            {sync.error}
                        </span>
                        {synced && <span className='sec'>{synced}</span>}
                    </span>
                    {sync.errorKind === 'certificate' && sync.untrustedCert ? (
                        <button
                            type='button'
                            className='btn compact'
                            onClick={() => {
                                void api
                                    .trustCertificate(
                                        sync.untrustedCert!.fingerprint,
                                        snap.syncAccountId,
                                    )
                                    .catch((error) => toast(ipcMessage(error)));
                            }}
                        >
                            {t.trustCert}
                        </button>
                    ) : sync.errorKind === 'auth' ? (
                        <button
                            type='button'
                            className='btn compact'
                            onClick={() => {
                                void api.openSettings();
                            }}
                        >
                            {t.openSettings}
                        </button>
                    ) : (
                        <button
                            type='button'
                            className='btn compact'
                            onClick={() => {
                                void api.syncNow();
                            }}
                        >
                            {t.retry}
                        </button>
                    )}
                </React.Fragment>
            )}
            {(sync.phase === 'ok' || sync.phase === 'idle') && (
                <React.Fragment>
                    <span className='grow'>{synced ?? t.syncedJustNow}</span>
                    <span className='ter'>v{snap.version}</span>
                </React.Fragment>
            )}
        </div>
    );
}
