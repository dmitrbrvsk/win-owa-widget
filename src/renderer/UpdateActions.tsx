import * as React from 'react';
import { useState } from 'react';

import { type Dict } from '../shared/i18n';
import { type UpdateActionResult, type UpdateNoticeState } from '../shared/updateNotice';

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

function CheckAgain({
    t,
    disabled,
    onError,
}: {
    t: Dict;
    disabled: boolean;
    onError: (message: string) => void;
}) {
    const [checking, setChecking] = useState(false);
    // A check can fail while this window is still awaiting the download IPC reply.
    return (
        <React.Fragment>
            <div className='hint msg bad' role='alert'>
                {t.updatesRecheckHint}
            </div>
            <button
                type='button'
                className='btn compact'
                disabled={disabled || checking}
                onClick={() => {
                    onError('');
                    setChecking(true);
                    void api
                        .checkForUpdates()
                        .catch((e) => onError(ipcMessage(e)))
                        .finally(() => setChecking(false));
                }}
            >
                {checking ? t.updatesChecking : t.updatesRecheck}
            </button>
        </React.Fragment>
    );
}

/** Buttons for a newer release: built-in download when this copy can replace itself, GitHub otherwise. */
export function UpdateActions({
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
    const [opening, setOpening] = useState(false);
    const run = (action: () => Promise<UpdateActionResult>) => {
        onError('');
        setBusy(true);
        void action()
            .catch((e) => onError(ipcMessage(e)))
            .finally(() => setBusy(false));
    };
    const blocked = busy || opening || disabled;
    const install = notice.install?.version === version ? notice.install : undefined;
    const failures = {
        error: t.updatesDownloadFailed,
        signature: t.updatesSignatureFailed,
        replaced: t.updatesReplaced,
        changed: t.updatesChanged,
    };
    // Opening the release is independent of the download, which may remain pending.
    const release = (
        <button
            type='button'
            className={notice.canInstall ? 'btn compact' : 'btn primary compact'}
            disabled={disabled || opening || (busy && install?.phase !== 'downloading')}
            onClick={() => {
                onError('');
                setOpening(true);
                void api
                    .openUpdatePage(version)
                    .catch((e) => onError(ipcMessage(e)))
                    .finally(() => setOpening(false));
            }}
        >
            {notice.canInstall ? t.updatesDownload : t.updatesInstall}
        </button>
    );
    if (!notice.canInstall) return release;
    const recheck = notice.needsRecheck && (
        <CheckAgain t={t} disabled={disabled} onError={onError} />
    );
    if (install?.phase === 'downloading') {
        return (
            <React.Fragment>
                <div className='update-download'>
                    <div className='hint' role='status'>
                        {t.updatesDownloading(install.percent)}
                    </div>
                    <Progress percent={install.percent} label={t.updatesTitle} />
                </div>
                {recheck}
                {release}
            </React.Fragment>
        );
    }
    if (recheck)
        return (
            <React.Fragment>
                {recheck}
                {release}
            </React.Fragment>
        );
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
            {release}
        </React.Fragment>
    );
}
