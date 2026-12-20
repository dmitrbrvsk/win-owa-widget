import * as React from 'react';
import { useState } from 'react';

import { type Dict } from '../shared/i18n';
import { type UpdateCheckResult } from '../shared/types';
import { UPDATE_FAILURES, type UpdateNoticeState } from '../shared/updateNotice';

import { api } from './api';
import { ipcMessage } from './hooks';

function Progress({ percent, label }: { percent: number; label: string }) {
    return (
        <div
            className='update-progress'
            role='progressbar'
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
        >
            <i style={{ width: `${percent}%` }} />
        </div>
    );
}

/** Buttons for a newer release: built-in download when this copy can replace itself, GitHub otherwise. */
function UpdateActions({
    version,
    notice,
    t,
    disabled,
    onError,
}: {
    version: string;
    notice: UpdateNoticeState;
    t: Dict;
    disabled: boolean;
    onError: (message: string) => void;
}) {
    const [busy, setBusy] = useState(false);
    const run = (action: () => Promise<void>) => {
        onError('');
        setBusy(true);
        void action()
            .catch((e) => {
                const message = ipcMessage(e);
                // The shared snapshot owns these errors, so a retry in either window clears them.
                if (!Object.values(UPDATE_FAILURES).includes(message)) onError(message);
            })
            .finally(() => setBusy(false));
    };
    const blocked = busy || disabled;
    const install = notice.install?.version === version ? notice.install : undefined;
    const failures = {
        error: t.updatesDownloadFailed,
        signature: t.updatesSignatureFailed,
        replaced: t.updatesReplaced,
        changed: t.updatesChanged,
    };
    if (!notice.canInstall) {
        return (
            <button
                type='button'
                className='btn primary compact'
                disabled={blocked}
                onClick={() => run(() => api.openUpdatePage(version))}
            >
                {t.updatesInstall}
            </button>
        );
    }
    if (install?.phase === 'downloading') {
        return (
            <div className='update-download'>
                <div className='hint' role='status'>
                    {t.updatesDownloading(install.percent)}
                </div>
                <Progress percent={install.percent} label={t.updatesTitle} />
            </div>
        );
    }
    if (install?.phase === 'downloaded') {
        return (
            <React.Fragment>
                <button
                    type='button'
                    className='btn primary compact'
                    disabled={blocked}
                    onClick={() => run(() => api.installUpdate(version))}
                >
                    {t.updatesInstallNow}
                </button>
                <div className='hint' role='status'>
                    {t.updatesDownloaded}
                </div>
            </React.Fragment>
        );
    }
    return (
        <React.Fragment>
            <button
                type='button'
                className='btn primary compact'
                disabled={blocked}
                onClick={() => run(() => api.downloadUpdate(version))}
            >
                {t.updatesDownloadNow}
            </button>
            {install && (
                <div className='hint msg bad' role='alert'>
                    {failures[install.phase]}
                </div>
            )}
            <button
                type='button'
                className='btn compact'
                disabled={blocked}
                onClick={() => run(() => api.openUpdatePage(version))}
            >
                {t.updatesDownload}
            </button>
        </React.Fragment>
    );
}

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
    const manualVersion = notice?.manualVersion;
    const [error, setError] = useState('');
    // Only a *new* offer supersedes a manual result. The IPC reply can arrive
    // before the snapshot removing the previous offer.
    const offered = notice?.availableVersion ?? manualVersion;
    const [previousOffer, setPreviousOffer] = useState(offered);
    if (previousOffer !== offered) {
        setPreviousOffer(offered);
        if (offered) {
            setResult(null);
            setError('');
        }
    }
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
                {notice && manualVersion && !notice.availableVersion && (
                    <div className='setting-row'>
                        <div className='msg ok' role='status'>
                            {t.updatesAvailable(manualVersion)}
                        </div>
                        <UpdateActions
                            key={manualVersion}
                            version={manualVersion}
                            notice={notice}
                            t={t}
                            disabled={busy}
                            onError={setError}
                        />
                    </div>
                )}
                {result?.status === 'current' && !notice?.availableVersion && !manualVersion && (
                    <div className='setting-row'>
                        <div className='msg ok' role='status'>
                            {t.updatesCurrent(result.currentVersion)}
                        </div>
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
        onError('');
        setBusy(true);
        void action()
            .catch((e) => onError(ipcMessage(e)))
            .finally(() => setBusy(false));
    };
    return (
        <section className='productivity-card update-banner' aria-label={t.updatesTitle}>
            <strong role='status'>{t.updatesAvailable(version)}</strong>
            <div className='hint'>
                {notice.canInstall ? t.updatesNoticeBodyInstall : t.updatesNoticeBody}
            </div>
            <div className='update-banner-actions'>
                <UpdateActions
                    version={version}
                    notice={notice}
                    t={t}
                    disabled={busy}
                    onError={onError}
                />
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
