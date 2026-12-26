// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { McpPanel } from '../src/renderer/mcp-panel';
import { MCP_PANEL_TEXT as text } from '../src/renderer/mcp-panel-text';
import { MCP_CAPABILITIES, type McpUiState } from '../src/shared/mcp';

import { demo, element, press } from './demoScreen';
import { click, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
const config = '{"command":"test-adapter"}';
const running: McpUiState = {
    access: { enabled: true, allowTitles: false },
    running: true,
    configuration: config,
};
it.each(MCP_CAPABILITIES)('requests only the selected permission %s', async (capability) => {
    // Arrange
    const { api, snap } = await demo();
    vi.spyOn(api, 'getMcpState').mockResolvedValue(running);
    const save = vi
        .spyOn(api, 'setMcpAccess')
        .mockImplementation(async (access) => ({ ...running, access }));
    await render(h(McpPanel, { snap }));

    // Act
    await press('input', MCP_CAPABILITIES.indexOf(capability));
    const checked = Array.from(document.querySelectorAll('input:checked'));
    await press('.switch');

    // Assert
    expect(checked).toHaveLength(1);
    expect(save.mock.calls[0][0]).toEqual({ ...running.access, [capability]: true });
    expect(save.mock.calls[1][0]).toEqual({ enabled: false, allowTitles: false });
});

it.each(['en', 'ru'] as const)(
    'shows a missing adapter and selects its directory on focus in %s',
    async (lang) => {
        // Arrange
        const { api, snap } = await demo(`lang=${lang}`);
        const path = 'profile/adapter';
        vi.spyOn(api, 'getMcpState').mockResolvedValue({
            ...running,
            running: false,
            adapter: { installed: false, directory: path },
        });
        await render(h(McpPanel, { snap }));

        // Act
        const directory = element<HTMLInputElement>('input[readonly]');
        directory.focus();

        // Assert
        expect(document.body.textContent).toContain(text[lang].adapterMissing);
        expect(directory.value).toBe(path);
        expect(directory.selectionEnd).toBe(path.length);
        expect(directory.selectionStart).toBe(0);
        expect(document.querySelector('pre')).toBeNull();
    },
);

it.each(['node', 'standalone'] as const)(
    'shows the %s runtime and copies configuration',
    async (runtime) => {
        // Arrange
        const { api, snap } = await demo();
        vi.spyOn(api, 'getMcpState').mockResolvedValue({ ...running, runtime });
        const copy = vi.spyOn(api, 'copyText');
        await render(h(McpPanel, { snap }));

        // Act
        await click(text.en.copy);

        // Assert
        expect(copy).toHaveBeenCalledExactlyOnceWith(config);
        expect(element('pre').textContent).toBe(config);
        expect(document.body.textContent).toContain(text.en.copied);
        expect(document.body.textContent).toContain(
            runtime === 'node' ? text.en.prerequisite : text.en.standalone,
        );
    },
);

it('stays locked on initial failure, then recovers on refresh', async () => {
    // Arrange
    const { api, snap } = await demo();
    vi.spyOn(api, 'getMcpState')
        .mockRejectedValueOnce(new Error('fail'))
        .mockResolvedValueOnce(running);
    await render(h(McpPanel, { snap }));

    // Act
    const locked = element<HTMLButtonElement>('.switch').disabled;
    const message = element('[role=alert]').textContent;
    await click(text.en.refresh);

    // Assert
    expect(locked).toBe(true);
    expect(message).toBe(text.en.loadError);
    expect(document.querySelector('[role=alert]')).toBeNull();
    expect(element('.switch').ariaChecked).toBe('true');
});

it.each(['copy', 'update'] as const)(
    'reports %s failures without revealing raw IPC errors',
    async (mode) => {
        // Arrange
        const { api, snap } = await demo();
        vi.spyOn(api, 'getMcpState').mockResolvedValue(running);
        vi.spyOn(api, 'copyText').mockRejectedValue(new Error('private data'));
        vi.spyOn(api, 'setMcpAccess').mockRejectedValue(new Error('private data'));
        await render(h(McpPanel, { snap }));

        // Act
        await press(mode === 'copy' ? '.support-preview button' : '.switch');

        // Assert
        expect(element('[role=alert]').textContent).toBe(
            mode === 'copy' ? text.en.copyError : text.en.updateError,
        );
        expect(document.body.textContent).not.toContain('private data');
        expect(Boolean(document.querySelector('pre'))).toBe(mode === 'copy');
    },
);

it('prevents a second update while waiting for consent', async () => {
    // Arrange
    const { api, snap } = await demo();
    const pending = Promise.withResolvers<McpUiState>();
    vi.spyOn(api, 'getMcpState').mockResolvedValue({
        ...running,
        running: false,
        access: { enabled: false, allowTitles: false },
    });
    const save = vi.spyOn(api, 'setMcpAccess').mockReturnValue(pending.promise);
    await render(h(McpPanel, { snap }));

    // Act
    await press('.switch');
    const status = document.body.textContent;
    await press('.switch');
    await act(async () => pending.resolve(running));

    // Assert
    expect(status).toContain(text.en.applying);
    expect(save).toHaveBeenCalledExactlyOnceWith({ enabled: true, allowTitles: false });
    expect(element('pre').textContent).toBe(config);
});
