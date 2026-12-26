import * as React from 'react';
import { useState } from 'react';

import { type Dict } from '../shared/i18n';
import { type UpdateCheckResult } from '../shared/types';
import { canPostponeUpdate, type UpdateNoticeState } from '../shared/update-notice';

import { api } from './api';
import { ipcMessage } from './hooks';
import { UpdateActions } from './update-actions';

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
            <h2 data-keywords='версия проверить обновления update version download'>
                {t.updatesTitle}
            </h2>
            <div className='card'>
                <div className='setting-row' data-setting={t.updatesAuto}>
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
                <div className='setting-row' data-setting={t.updatesCheck}>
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
                    <div className='setting-row update-banner-actions'>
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
    const postpone = () => {
        onError('');
        setBusy(true);
        void api
            .deferUpdate(version, false)
            .catch((e) => onError(ipcMessage(e)))
            .finally(() => setBusy(false));
    };
    return (
        <section className='productivity-card update-banner' aria-label={t.updatesTitle}>
            <div className='update-banner-actions'>
                <UpdateActions
                    version={version}
                    notice={notice}
                    t={t}
                    disabled={busy}
                    onError={onError}
                />
                {canPostponeUpdate(version, notice.install) && (
                    <button
                        type='button'
                        className='btn compact'
                        disabled={busy}
                        onClick={postpone}
                    >
                        {t.updatesLater}
                    </button>
                )}
            </div>
        </section>
    );
}
