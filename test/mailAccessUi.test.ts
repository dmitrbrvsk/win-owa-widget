// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, onTestFinished, vi } from 'vitest';

import { McpPanel } from '../src/renderer/mcp-panel';
import { MCP_CAPABILITIES } from '../src/shared/mcp';
import { type Snapshot } from '../src/shared/types';

const api = vi.hoisted(() => ({ getMcpState: vi.fn(), setMcpAccess: vi.fn() }));
vi.mock('../src/renderer/api', () => ({ api }));

it.each([true, false])(
    'keeps revocation available after a rejected grant (refresh succeeds: %s)',
    async (refresh) => {
        // Arrange
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const div = document.createElement('div');
        const root = createRoot(div);
        onTestFinished(async () => {
            await act(async () => root.unmount());
            vi.unstubAllGlobals();
        });
        const running = {
            running: true,
            access: { enabled: true, allowTitles: false, allowMailRead: true, allowMailSend: true },
        };
        api.getMcpState.mockReset().mockResolvedValueOnce(running);
        if (refresh) api.getMcpState.mockResolvedValueOnce(running);
        else api.getMcpState.mockRejectedValueOnce(new Error('private data'));
        api.setMcpAccess
            .mockRejectedValueOnce({ message: 'Слишком много запросов к серверу — подождите 45 с' })
            .mockResolvedValueOnce({ running: false, access: { enabled: false } });
        const snap = { settings: { language: 'en' }, sync: { phase: 'ok' } } as Snapshot;
        await act(async () => root.render(createElement(McpPanel, { snap })));
        const control = div.querySelector<HTMLButtonElement>('[role=switch]')!;

        // Act
        await act(async () =>
            div.querySelectorAll('input')[MCP_CAPABILITIES.indexOf('allowMailAttachments')].click(),
        );
        const read = div.querySelectorAll('input')[MCP_CAPABILITIES.indexOf('allowMailRead')];
        const state = [
            read.checked,
            read.disabled,
            control.getAttribute('aria-checked'),
            control.disabled,
            div.querySelector('[role=alert]')?.textContent,
        ];
        await act(async () => control.click());

        // Assert
        expect(api.getMcpState).toHaveBeenCalledTimes(2);
        expect(state).toEqual([true, !refresh, 'true', false, expect.stringContaining('45')]);
        expect(api.setMcpAccess).toHaveBeenLastCalledWith({ enabled: false, allowTitles: false });
        expect(control.getAttribute('aria-checked')).toBe('false');
    },
);
