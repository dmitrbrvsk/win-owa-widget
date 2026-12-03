import * as React from 'react';
import { useState } from 'react';

import { type Dict } from '../shared/i18n';
import { type UpdateCheckResult } from '../shared/types';
import { type UpdateNoticeState } from '../shared/updateNotice';

import { api } from './api';
import { ipcMessage } from './hooks';

export function UpdateCheck({
    version,
    t,
    notice,
}: {
    version: string;
    t: Dict;
    notice?: UpdateNoticeState;
}) {
    const [autoBusy, setAutoBusy] = useState(false);
    const enabled = notice?.enabled ?? false;
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<UpdateCheckResult | null>(null);
    const [error, setError] = useState('');
    async function check() {
        if (busy) return;
        setBusy(true);
        setError('');
        setResult(null);
        try {
            setResult(await api.checkForUpdates());
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    }
    return (
        <React.Fragment>
            <h2>{t.updatesTitle}</h2>
            <div className='card'>
                <div className='setting-row'>
                    <div className='label'>
                        <div>{t.updatesAuto}</div>
                        <div className='hint'>{t.updatesAutoHint}</div>
                    </div>
                    <button
                        type='button'
                        role='switch'
                        aria-checked={enabled}
                        aria-label={t.updatesAuto}
                        className='switch'
                        disabled={autoBusy}
                        onClick={() => {
                            setAutoBusy(true);
                            setError('');
                            void api
                                .setUpdateNotifications(!enabled)
                                .catch((e) => setError(ipcMessage(e)))
                                .finally(() => setAutoBusy(false));
                        }}
                    />
                </div>
                <div className='setting-row'>
                    <div className='label'>
                        <div>{t.updatesVersion(version)}</div>
                        <div className='hint'>{t.updatesHint}</div>
                    </div>
                    <button
                        type='button'
                        className='btn compact'
                        disabled={busy}
                        onClick={() => {
                            void check();
                        }}
                    >
                        {busy ? t.updatesChecking : t.updatesCheck}
                    </button>
                </div>
                {notice?.availableVersion && (
                    <UpdateNoticeBanner notice={notice} t={t} onError={setError} />
                )}
                {result && (
                    <div className='setting-row'>
                        <div className='msg ok' role='status'>
                            {result.status === 'available'
                                ? t.updatesAvailable(result.latestVersion)
                                : t.updatesCurrent(result.currentVersion)}
                        </div>
                        {result.status === 'available' && (
                            <button
                                type='button'
                                className='btn primary compact'
                                onClick={() => {
                                    void api.openUpdatePage().catch((e) => setError(ipcMessage(e)));
                                }}
                            >
                                {t.updatesDownload}
                            </button>
                        )}
                    </div>
                )}
                {error && (
                    <div className='setting-row msg bad' role='alert'>
                        {error}
                    </div>
                )}
            </div>
        </React.Fragment>
    );
}

/** Native toast fallback and persistent indication while a newer release is known. */
export function UpdateNoticeBanner({
    notice,
    t,
    onError,
}: {
    notice: UpdateNoticeState;
    t: Dict;
    onError: (message: string) => void;
}) {
    const version = notice.availableVersion;
    const [busy, setBusy] = useState(false);
    if (!notice.enabled || !version) return null;
    const run = (action: () => Promise<void>) => {
        setBusy(true);
        void action()
            .catch((e) => onError(ipcMessage(e)))
            .finally(() => setBusy(false));
    };
    return (
        <section className='productivity-card update-banner' aria-label={t.updatesTitle}>
            <strong role='status'>{t.updatesAvailable(version)}</strong>
            <div className='hint'>{t.updatesNoticeBody}</div>
            <div className='update-banner-actions'>
                <button
                    type='button'
                    className='btn primary compact'
                    disabled={busy}
                    onClick={() => run(() => api.openUpdatePage(version))}
                >
                    {t.updatesInstall}
                </button>
                <button
                    type='button'
                    className='btn compact'
                    disabled={busy}
                    onClick={() => run(() => api.deferUpdate(version, false))}
                >
                    {t.updatesLater}
                </button>
                <button
                    type='button'
                    className='btn compact'
                    disabled={busy}
                    onClick={() => run(() => api.deferUpdate(version, true))}
                >
                    {t.updatesSkip}
                </button>
            </div>
        </section>
    );
}
