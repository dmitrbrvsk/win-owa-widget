import { useCallback, useEffect, useRef, useState } from 'react';

import { MCP_CAPABILITIES, type McpAccess, type McpUiState } from '../shared/mcp';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { useI18n } from './hooks';
import { McpAdapterSetup } from './McpAdapterSetup';
import {
    MCP_PANEL_TEXT as TEXT,
    type McpPanelError as PanelError,
    type McpPanelText as PanelText,
} from './mcpPanelText';

function runtimeHint(state: McpUiState | null, text: PanelText) {
    return state?.runtime === 'standalone' ? text.standalone : text.prerequisite;
}

function panelStatus(state: McpUiState | null, loading: boolean, busy: boolean, text: PanelText) {
    if (loading) return text.loading;
    if (busy) return text.applying;
    if (browserDemo(state)) return text.browserDemo;
    if (!state || state.error === 'unavailable') return text.unavailable;
    if (state.adapter && !state.adapter.installed) return text.adapterMissing;
    if (state.demo) return `${state.running ? text.running : text.disabled}. ${text.demo}`;
    return state.running ? text.running : text.disabled;
}

function browserDemo(state: McpUiState | null) {
    return !!state?.demo && state.error === 'unavailable' && !state.running;
}

function controlsLocked(state: McpUiState | null, loading: boolean, busy: boolean) {
    return loading || busy || !state || browserDemo(state);
}

function accessWith(state: McpUiState | null): McpAccess {
    return { enabled: false, allowTitles: false, ...state?.access };
}

export function McpPanel({ snap }: { snap: Snapshot }) {
    const { lang } = useI18n(snap);
    const text = TEXT[lang];
    const [state, setState] = useState<McpUiState | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<PanelError | null>(null);
    const [copied, setCopied] = useState(false);
    const mounted = useRef(false);
    const changing = useRef(false);
    const revision = useRef(0);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            revision.current += 1;
        };
    }, []);

    const refresh = useCallback(() => {
        if (!mounted.current || changing.current) return Promise.resolve();
        revision.current += 1;
        const { current } = revision;
        return api
            .getMcpState()
            .then((next) => {
                if (!mounted.current || revision.current !== current) return;
                setState(next);
                setError(null);
                setCopied(false);
            })
            .catch(() => {
                if (!mounted.current || revision.current !== current) return;
                setState(null);
                setError('loadError');
            })
            .finally(() => {
                if (mounted.current && revision.current === current) setLoading(false);
            });
    }, []);

    useEffect(() => {
        void refresh();
    }, [refresh, snap.settings.privacyMode, snap.sync.phase, snap.sync.lastSuccess]);

    async function changeAccess(access: McpAccess) {
        if (!state || browserDemo(state) || changing.current) return;
        changing.current = true;
        revision.current += 1;
        const { current } = revision;
        setBusy(true);
        setError(null);
        setCopied(false);
        if (!access.enabled) setState({ ...state, access, running: false, configuration: '' });
        try {
            const next = await api.setMcpAccess(access);
            if (mounted.current && revision.current === current) setState(next);
        } catch {
            if (mounted.current && revision.current === current) {
                setState(null);
                setError('updateError');
            }
        } finally {
            changing.current = false;
            if (mounted.current && revision.current === current) setBusy(false);
        }
    }

    async function copyConfiguration() {
        if (!state?.running || !state.configuration || busy) return;
        const { current } = revision;
        setError(null);
        setCopied(false);
        try {
            await api.copyText(state.configuration);
            if (mounted.current && revision.current === current) setCopied(true);
        } catch {
            if (mounted.current && revision.current === current) setError('copyError');
        }
    }

    const enabled = state?.access.enabled ?? false;
    const unavailable = !state || state.error === 'unavailable';
    const status = panelStatus(state, loading, busy, text);
    const controlsDisabled = controlsLocked(state, loading, busy);
    const configuration = state?.running ? state.configuration : '';

    return (
        <section aria-label='Local MCP'>
            <h2>Local MCP</h2>
            <div className='card' aria-busy={loading || busy}>
                <div className='setting-row'>
                    <div className='label'>
                        <div>{text.enable}</div>
                        <div className='hint'>{text.scope}</div>
                    </div>
                    <button
                        type='button'
                        role='switch'
                        aria-checked={enabled}
                        aria-label={text.enable}
                        className='switch'
                        disabled={controlsDisabled}
                        onClick={() => {
                            void changeAccess({ enabled: !enabled, allowTitles: false });
                        }}
                    />
                </div>
                <div className='setting-row'>
                    <label>
                        <input
                            type='checkbox'
                            checked={state?.access.allowTitles ?? false}
                            disabled={controlsDisabled || !enabled}
                            onChange={(event) => {
                                void changeAccess({
                                    ...accessWith(state),
                                    enabled: true,
                                    allowTitles: event.target.checked,
                                });
                            }}
                        />{' '}
                        {text.titles}
                    </label>
                </div>
                {MCP_CAPABILITIES.filter((name) => name !== 'allowTitles').map((name) => (
                    <div className='setting-row' key={name}>
                        <label>
                            <input
                                type='checkbox'
                                checked={state?.access[name] ?? false}
                                disabled={controlsDisabled || !enabled}
                                onChange={(event) => {
                                    void changeAccess({
                                        ...accessWith(state),
                                        enabled: true,
                                        [name]: event.target.checked,
                                    });
                                }}
                            />{' '}
                            {text.capabilities[name]}
                        </label>
                    </div>
                ))}
                <div className='setting-row'>
                    <div className='hint'>{text.capabilityHint}</div>
                </div>
                <div className='setting-row'>
                    <div className='hint'>{text.privacy}</div>
                </div>
                <div className='setting-row'>
                    <div className='hint'>{text.consent}</div>
                </div>
                <div className='setting-row'>
                    <div className='hint'>{text.provider}</div>
                </div>
                <div className='setting-row'>
                    <div
                        className={`msg ${unavailable && !loading && !state?.demo ? 'bad' : ''}`}
                        role='status'
                    >
                        {status}
                    </div>
                    <button
                        type='button'
                        className='btn compact'
                        disabled={loading || busy}
                        onClick={() => {
                            setLoading(true);
                            void refresh();
                        }}
                    >
                        {text.refresh}
                    </button>
                </div>
                <McpAdapterSetup
                    state={state}
                    label={text.adapterFolder}
                    hint={text.adapterInstall}
                />
                {error && (
                    <div className='setting-row msg bad' role='alert'>
                        {text[error]}
                    </div>
                )}
                {configuration && (
                    <div className='support-preview'>
                        <div className='hint'>{runtimeHint(state, text)}</div>
                        <h3>{text.configuration}</h3>
                        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                            {configuration}
                        </pre>
                        <button
                            type='button'
                            className='btn compact'
                            disabled={busy}
                            onClick={() => {
                                void copyConfiguration();
                            }}
                        >
                            {text.copy}
                        </button>
                        {copied && (
                            <div className='hint' role='status'>
                                {text.copied}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}
