import { Fragment } from 'react';

import { AccountManagement } from './account-management';
import { api } from './api';
import { ipcMessage } from './hooks';
import { SettingsConnectionTest } from './settings-diagnostics';
import { type useSettings } from './use-settings';

type ConnectionProps = ReturnType<typeof useSettings>['connectionSettings'];
export function ConnectionSettings(props: ConnectionProps) {
    const {
        snap,
        t,
        acc,
        server,
        setAcc,
        saveError,
        passwordDropped,
        lang,
        setPassword,
        storedPassword,
        password,
        setClearPassword,
        pinned,
        setSaveError,
        diagnosticsOwner,
        editingConnection,
        update,
    } = props;
    return (
        <>
            {snap.accounts ? <AccountManagement snap={snap} /> : <ServerSettings {...props} />}
            {(!snap.accounts || snap.selectedAccountId) && (
                <Fragment>
                    <h2 data-keywords='подключение логин пароль вход сертификат учетная запись account credentials user password connection certificate test'>
                        {t.account}
                    </h2>
                    <div className='card'>
                        {snap.accounts && saveError && (
                            <div className='setting-row msg bad' role='alert'>
                                {saveError}
                            </div>
                        )}
                        {snap.accounts && passwordDropped && (
                            <div className='setting-row msg bad' role='status'>
                                {lang === 'en'
                                    ? 'Enter the password for the updated account.'
                                    : 'Введите пароль для изменённого аккаунта.'}
                            </div>
                        )}
                        <div className='setting-row' data-setting={t.username}>
                            <div className='label'>
                                <div>{t.username}</div>
                                <div className='hint'>{t.usernameHint}</div>
                                <div className='hint'>{t.credentialsHint}</div>
                            </div>
                            <input
                                className='field'
                                value={acc.username}
                                spellCheck={false}
                                autoComplete='username'
                                onChange={(e) => {
                                    setAcc({ username: e.target.value });
                                    if (snap.accounts && !e.target.value.trim()) setPassword('');
                                }}
                            />
                        </div>
                        {snap.accounts && (
                            <div className='setting-row' data-setting={t.serverUrl}>
                                <div className='label'>{t.serverUrl}</div>
                                <input
                                    className={`field${server.ok ? '' : ' bad'}`}
                                    aria-label={t.serverUrl}
                                    value={acc.serverUrl}
                                    spellCheck={false}
                                    onChange={(event) => setAcc({ serverUrl: event.target.value })}
                                />
                            </div>
                        )}
                        {(!snap.accounts || !!acc.username.trim()) && (
                            <div className='setting-row' data-setting={t.password}>
                                <div className='label'>
                                    <div>{t.password}</div>
                                    {storedPassword && (
                                        <div className='hint'>{t.passwordStored}</div>
                                    )}
                                </div>
                                <div className='col' style={{ gap: 4, alignItems: 'flex-end' }}>
                                    <input
                                        className='field'
                                        type='password'
                                        value={password}
                                        autoComplete='current-password'
                                        placeholder={storedPassword ? '••••••••' : ''}
                                        onChange={(e) => {
                                            setPassword(e.target.value);
                                            setClearPassword(false);
                                        }}
                                    />
                                    {storedPassword && (
                                        <button
                                            data-setting={t.passwordClear}
                                            type='button'
                                            className='btn compact'
                                            onClick={() => {
                                                setClearPassword(true);
                                                setPassword('');
                                            }}
                                        >
                                            {t.passwordClear}
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                        {pinned.trustedCertFingerprint && (
                            <div className='setting-row' data-setting={t.certificate}>
                                <div className='label'>
                                    <div>{t.certificate}</div>
                                    <div
                                        className='hint nowrap'
                                        style={{ maxWidth: 360 }}
                                        title={pinned.trustedCertFingerprint}
                                    >
                                        {t.trustedCert} ({pinned.trustedCertHost}):{' '}
                                        {pinned.trustedCertFingerprint}
                                    </div>
                                </div>
                                <button
                                    data-setting={t.forgetCert}
                                    type='button'
                                    className='btn compact'
                                    onClick={() => {
                                        void api
                                            .forgetCertificate(snap.selectedAccountId)
                                            .catch((e) => setSaveError(ipcMessage(e)));
                                    }}
                                >
                                    {t.forgetCert}
                                </button>
                            </div>
                        )}
                        <SettingsConnectionTest
                            key={diagnosticsOwner}
                            accountId={snap.selectedAccountId}
                            t={t}
                            hint={
                                editingConnection
                                    ? lang === 'en'
                                        ? 'Save the updated account before testing the connection.'
                                        : 'Сохраните изменённый аккаунт перед проверкой подключения.'
                                    : t.privacyNote
                            }
                            disabled={!server.ok || editingConnection}
                            testConnection={() =>
                                api.testConnection(update(), snap.selectedAccountId)
                            }
                        />
                    </div>
                </Fragment>
            )}
        </>
    );
}

function ServerSettings({
    snap,
    t,
    acc,
    server,
    setAcc,
    save,
    serverSaved,
    saveError,
    passwordDropped,
    serverChanged,
}: ConnectionProps) {
    return (
        <Fragment>
            <h2 data-keywords='адрес сервера owa exchange server url'>{t.server}</h2>
            <div className='card'>
                <div className='setting-row' data-setting={t.serverUrl}>
                    <div className='label'>
                        <div>{t.serverUrl}</div>
                        <div className='hint'>{t.serverHint}</div>
                    </div>
                    <input
                        className={`field${acc.serverUrl && !server.ok ? ' bad' : ''}`}
                        value={acc.serverUrl}
                        placeholder='mail.company.ru'
                        spellCheck={false}

                        autoFocus={!snap.settings.account.serverUrl}
                        onChange={(e) => setAcc({ serverUrl: e.target.value })}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && server.ok) void save('server');
                        }}
                    />
                </div>
                <div className='setting-row'>
                    <div className='label'>
                        {server.ok ? (
                            <div className='msg ok' role='status'>
                                {t.serverWillUse(server.url)}
                            </div>
                        ) : acc.serverUrl ? (
                            <div className='msg bad' role='alert'>
                                {t.serverProblem[server.problem]}
                            </div>
                        ) : (
                            <div className='hint'>{t.serverProblem.empty}</div>
                        )}
                        {serverSaved && (
                            <div className='msg ok' role='status'>
                                {t.serverSaved}
                            </div>
                        )}
                        {saveError && (
                            <div className='msg bad' role='alert'>
                                {saveError}
                            </div>
                        )}
                        {passwordDropped && (
                            <div className='msg bad' role='status'>
                                {t.passwordDropped}
                            </div>
                        )}
                    </div>
                    <button
                        type='button'
                        className='btn primary'
                        disabled={!server.ok || !serverChanged}
                        onClick={() => {
                            void save('server');
                        }}
                    >
                        {t.saveServer}
                    </button>
                </div>
            </div>
        </Fragment>
    );
}
