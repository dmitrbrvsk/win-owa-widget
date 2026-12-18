import { statSync } from 'node:fs';
import nodePath from 'node:path';

import { writePrivateJson } from '../../mcp/privateFiles';
import {
    MCP_CAPABILITIES,
    type McpAccess,
    type McpUiState,
    parseMcpAccess,
} from '../../shared/mcp';
import { RequestGate } from '../limits';

import { accountBinding, McpAccessStore, NO_MCP_ACCESS } from './accessStore';
import { type ReadBridge } from './bridge';
import { type McpCalendarView } from './catalog';
import { McpSession } from './controllerSession';
import { type McpSource, mergeScopes, scopedView, sourceBinding } from './controllerView';
import { type Toolbox, type ToolContext } from './toolbox';

interface ControllerOptions {
    directory: string;
    cliPath: string;
    standalone?: boolean;
    view: () => McpCalendarView;
    confirm: (access: McpAccess, label?: string) => Promise<boolean>;
    sources?: () => McpSource[];
    /** Handles the tools beyond the original four. */
    tools?: (context: ToolContext) => Toolbox | Promise<Toolbox>;
}

export class McpController {
    private readonly store: McpAccessStore;
    private readonly consentGate = new RequestGate(1, 3, 60_000);
    private access = { ...NO_MCP_ACCESS };
    private scopes = new Map<string, McpAccess>();
    private binding = '';
    private epoch = 0;
    private scopedConsentEpoch = 0;
    private bridge?: ReadBridge;
    private failed = false;

    constructor(private readonly options: ControllerOptions) {
        this.store = new McpAccessStore(options.directory);
    }

    private currentBinding(): string {
        const view = this.options.view();
        return accountBinding(view.account, view.demo);
    }

    async initialize(): Promise<void> {
        this.close();
        this.binding = this.currentBinding();
        if (this.options.sources) {
            this.scopes = this.store.loadScopes(
                new Map(
                    this.options
                        .sources()
                        .map((source) => [
                            sourceBinding(source),
                            accountBinding(source.owner, false),
                        ]),
                ),
            );
            this.access = mergeScopes(this.scopes);
        } else {
            this.access = this.store.load(this.binding);
        }
        try {
            if (this.access.enabled) await this.restart();
        } catch {
            this.close();
            this.failed = true;
        }
    }

    state(id?: string): McpUiState {
        if (this.access.enabled && this.binding !== this.currentBinding()) this.revoke();
        const running = !!this.bridge && this.access.enabled;
        const adapter = this.standaloneAdapter();
        const source = this.options.sources?.().find((entry) => entry.id === id);
        const access = this.options.sources
            ? ((source && this.scopes.get(sourceBinding(source))) ?? NO_MCP_ACCESS)
            : this.access;
        return {
            access: { ...access },
            running,
            runtime: this.options.standalone ? 'standalone' : 'node',
            ...(adapter ? { adapter } : {}),
            configuration: running ? this.connectionText(adapter?.installed ?? true) : '',
            ...(this.failed ? { error: 'unavailable' as const } : {}),
            demo: this.options.view().demo,
        };
    }

    private connectionText(adapterInstalled: boolean): string {
        if (!adapterInstalled) return '';
        const { standalone, cliPath } = this.options;
        return JSON.stringify(
            {
                mcpServers: {
                    'owa-widget': {
                        command: standalone ? cliPath : 'node',
                        args: [
                            ...(standalone ? [] : [cliPath]),
                            '--connection-file',
                            this.store.connectionFile,
                        ],
                    },
                },
            },
            null,
            2,
        );
    }

    private standaloneAdapter(): McpUiState['adapter'] {
        if (!this.options.standalone) return;
        const { cliPath } = this.options;
        const directory = nodePath.dirname(cliPath);
        try {
            return {
                directory,
                installed: statSync(cliPath, { throwIfNoEntry: false })?.isFile() ?? false,
            };
        } catch {
            return { directory, installed: false };
        }
    }

    async setAccess(raw: unknown, id?: string, check?: () => void): Promise<McpUiState> {
        const parsed = parseMcpAccess(raw);
        const next = parsed.enabled ? parsed : { ...NO_MCP_ACCESS };
        if (this.options.sources) return this.setScope(id, next, check);
        const binding = this.currentBinding();
        const { epoch } = this;
        const { revision } = this.options.view();
        const widening =
            next.enabled &&
            (!this.access.enabled ||
                MCP_CAPABILITIES.some((name) => next[name] && !this.access[name]));
        if (widening) {
            const release = this.consentGate.enter();
            try {
                const approved = await this.options.confirm(next);
                if (
                    epoch !== this.epoch ||
                    binding !== this.currentBinding() ||
                    revision !== this.options.view().revision
                )
                    throw new Error('MCP permission request expired');
                if (!approved) return this.state();
            } finally {
                release();
            }
        }
        // Disabling or narrowing never waits behind an outstanding approval or server startup.
        this.close();
        this.binding = binding;
        try {
            this.store.save(binding, next);
            this.access = { ...next };
            this.failed = false;
            if (next.enabled) await this.restart();
        } catch {
            this.close();
            this.failed = true;
            throw new Error('MCP permissions could not be saved');
        }
        return this.state();
    }

    private async setScope(id: string | undefined, next: McpAccess, check?: () => void) {
        const source = this.options.sources?.().find((entry) => entry.id === id);
        if (!source) throw new Error('Аккаунт не найден');
        const key = sourceBinding(source);
        const previous = this.scopes.get(key) ?? NO_MCP_ACCESS;
        if (
            previous.enabled === next.enabled &&
            MCP_CAPABILITIES.every((name) => previous[name] === next[name])
        ) {
            if (!next.enabled) this.scopedConsentEpoch += 1;
            return this.state(id);
        }
        const widened =
            next.enabled &&
            (!previous.enabled || MCP_CAPABILITIES.some((name) => next[name] && !previous[name]));
        if (widened && !(await this.confirmScope(id, source, next, key, check)))
            return this.state(id);
        if (next.enabled) this.scopes.set(key, next);
        else this.scopes.delete(key);
        await this.applyScopes();
        return this.state(id);
    }

    private async confirmScope(
        id: string | undefined,
        source: McpSource,
        next: McpAccess,
        key: string,
        check?: () => void,
    ): Promise<boolean> {
        const release = this.consentGate.enter();
        const { epoch, scopedConsentEpoch } = this;
        try {
            if (!(await this.options.confirm(next, source.label))) return false;
            check?.();
            const current = this.options.sources?.().find((entry) => entry.id === id);
            if (
                epoch !== this.epoch ||
                scopedConsentEpoch !== this.scopedConsentEpoch ||
                !current ||
                sourceBinding(current) !== key ||
                current.revision !== source.revision
            )
                throw new Error('MCP permission request expired');
            return true;
        } finally {
            release();
        }
    }

    async removeSource(id: string, owner: string) {
        const key = accountBinding(JSON.stringify([id, owner]), false);
        if (this.scopes.delete(key)) await this.applyScopes();
    }

    private async applyScopes() {
        this.close();
        try {
            this.store.saveScopes(this.scopes);
            this.access = mergeScopes(this.scopes);
            this.failed = false;
            if (this.access.enabled) await this.restart();
        } catch {
            this.close();
            this.scopes.clear();
            this.failed = true;
            throw new Error('MCP permissions could not be saved');
        }
    }

    private calendarView(): McpCalendarView {
        const view = this.options.view();
        if (!this.options.sources) return view;
        return scopedView(view, this.options.sources(), this.scopes);
    }

    /** Account changes revoke immediately, including while a confirmation/startup is pending. */
    revoke(): void {
        this.close();
        this.binding = this.currentBinding();
        try {
            this.store.save(this.binding, NO_MCP_ACCESS);
        } catch {
            this.failed = true;
        }
    }

    /** App shutdown removes the ephemeral key, while the user's saved permission survives restart. */
    close(): void {
        this.epoch += 1;
        this.bridge?.close();
        this.bridge = undefined;
        this.access = { ...NO_MCP_ACCESS };
        try {
            this.store.removeConnection();
        } catch {
            this.failed = true;
        }
    }

    private async restart(): Promise<void> {
        const { epoch, binding } = this;
        const session = new McpSession({
            view: () => this.calendarView(),
            access: () => this.access,
            accessFor: (accountId) => this.accessFor(accountId),
            isActive: () =>
                epoch === this.epoch && binding === this.currentBinding() && this.access.enabled,
            ...(this.options.tools ? { getTools: this.options.tools } : {}),
        });
        const bridge = await session.open();
        if (epoch !== this.epoch || binding !== this.currentBinding()) {
            bridge.close();
            return;
        }
        try {
            writePrivateJson(this.store.connectionFile, bridge.connection);
            this.bridge = bridge;
        } catch {
            bridge.close();
            throw new Error('MCP connection unavailable');
        }
    }

    private accessFor(accountId: string | undefined): McpAccess {
        if (!this.options.sources) return this.access;
        const source = this.options.sources().find((entry) => entry.id === accountId);
        return source ? (this.scopes.get(sourceBinding(source)) ?? NO_MCP_ACCESS) : NO_MCP_ACCESS;
    }
}
