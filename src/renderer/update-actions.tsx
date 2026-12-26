import * as React from 'react';
import { useState } from 'react';

import { type Dict } from '../shared/i18n';
import { type UpdateActionResult, type UpdateNoticeState } from '../shared/update-notice';

import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';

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

type ActionsProps = {
    version: string;
    notice: UpdateNoticeState;
    t: Dict;
    disabled: boolean;
    onError: (message: string) => void;
};

export function UpdateActions(props: ActionsProps) {
    const { version, notice, t, disabled, onError } = props;
    const [opening, setOpening] = useState(false);
    const blocked = opening || disabled;
    const open = () => {
        if (blocked) return;
        onError('');
        setOpening(true);
        void api
            .openUpdatePage(version)
            .catch((e) => onError(ipcMessage(e)))
            .finally(() => setOpening(false));
    };
    return (
        <React.Fragment>
            <div className='update-heading'>
                <strong role='status'>{t.updatesAvailable(version)}</strong>
                {notice.canInstall && (
                    // The main process owns the verified URL. The renderer sends only the version.
                    <a
                        role='link'
                        className='update-release'
                        tabIndex={blocked ? -1 : 0}
                        aria-disabled={blocked}
                        onClick={open}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.repeat) open();
                        }}
                    >
                        {t.updatesDownload}
                        <Icon name='external' size={13} />
                    </a>
                )}
            </div>
            {!notice.canInstall && notice.availableVersion && (
                <div className='hint update-manual'>{t.updatesNoticeBody}</div>
            )}
            {notice.canInstall ? (
                <InstallActions {...props} />
            ) : (
                <button
                    type='button'
                    className='btn primary compact'
                    disabled={blocked}
                    onClick={open}
                >
                    {t.updatesInstall}
                </button>
            )}
        </React.Fragment>
    );
}

function InstallActions({ version, notice, t, disabled, onError }: ActionsProps) {
    const [busy, setBusy] = useState(false);
    const run = (action: () => Promise<UpdateActionResult>) => {
        onError('');
        setBusy(true);
        void action()
            .catch((e) => onError(ipcMessage(e)))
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
            </React.Fragment>
        );
    }
    if (recheck) return recheck;
    if (install?.phase === 'downloaded') {
        return (
            <React.Fragment>
                <div className='hint update-ready' role='status'>
                    <Icon name='check' size={14} color='var(--ok)' weight={2.2} />
                    {t.updatesDownloaded}
                </div>
                <button
                    type='button'
                    className='btn primary compact'
                    disabled={blocked}
                    onClick={() => run(() => api.installUpdate(version))}
                >
                    {t.updatesInstallNow}
                </button>
            </React.Fragment>
        );
    }
    return (
        <React.Fragment>
            {install && (
                <div className='hint msg bad' role='alert'>
                    {failures[install.phase]}
                </div>
            )}
            <button
                type='button'
                className='btn primary compact'
                disabled={blocked}
                onClick={() => run(() => api.downloadUpdate(version))}
            >
                {t.updatesDownloadNow}
            </button>
        </React.Fragment>
    );
}
