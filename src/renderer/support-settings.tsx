import { AccountRecovery } from './account-recovery';
import { api } from './api';
import { McpPanel } from './mcp-panel';
import { SettingsSupportReport } from './settings-diagnostics';
import { ForgetFrequentRow } from './shortcut-settings';
import { type useSettings } from './use-settings';

export function SupportSettings({
    t,
    diagnosticsOwner,
    snap,
    notesMsg,
    deleteNotes,
    cacheMsg,
    resetCache,
}: ReturnType<typeof useSettings>['supportSettings']) {
    return (
        <>
            <h2 data-keywords='кеш кэш удалить заметки история лог журнал отчет поддержка частые контакты знакомство diagnostics cache notes history log support report welcome contacts'>
                {t.diagnostics}
            </h2>
            <div className='card'>
                <SettingsSupportReport key={diagnosticsOwner} t={t} />
                <div className='setting-row' data-setting={t.openLog}>
                    <div className='label'>
                        <div className='hint'>{t.logHint}</div>
                        <div className='hint nowrap' style={{ maxWidth: 420 }} title={snap.logPath}>
                            {snap.logPath}
                        </div>
                    </div>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() => {
                            void api.openLog();
                        }}
                    >
                        {t.openLog}
                    </button>
                </div>
                <div className='setting-row' data-setting={t.welcomeShow}>
                    <div className='label'>
                        <div className='hint'>{t.welcomeShowHint}</div>
                    </div>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() => {
                            void api.openWelcome();
                        }}
                    >
                        {t.welcomeShow}
                    </button>
                </div>
                <div className='setting-row' data-setting={t.notesDelete}>
                    <div className='label'>
                        <div className='hint'>{t.notesHint}</div>
                        <AccountRecovery key={snap.participantGroups.account} snap={snap} t={t} />
                        {snap.hasUnassignedNotes && (
                            <div className='msg' role='status'>
                                {t.notesUnassigned}
                            </div>
                        )}
                        {notesMsg && (
                            <div className={`msg ${notesMsg.ok ? 'ok' : 'bad'}`} role='status'>
                                {notesMsg.text}
                            </div>
                        )}
                    </div>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() => {
                            void deleteNotes();
                        }}
                    >
                        {t.notesDelete}
                    </button>
                </div>
                <ForgetFrequentRow t={t} />
                <div
                    className='setting-row'
                    data-setting={t.clearCache}
                    data-keywords='сбросить кеш кэш очистить clear reset cache'
                >
                    <div className='label'>
                        <div className='hint'>{t.clearCacheHint}</div>
                        {cacheMsg && (
                            <div className={`msg ${cacheMsg.ok ? 'ok' : 'bad'}`} role='status'>
                                {cacheMsg.text}
                            </div>
                        )}
                    </div>
                    <button
                        type='button'
                        className='btn compact'
                        onClick={() => {
                            void resetCache();
                        }}
                    >
                        {t.clearCache}
                    </button>
                </div>
            </div>
            {(!snap.accounts || snap.selectedAccountId) && (
                <McpPanel
                    key={snap.selectedAccountId ?? snap.participantGroups.account}
                    snap={snap}
                />
            )}
        </>
    );
}
