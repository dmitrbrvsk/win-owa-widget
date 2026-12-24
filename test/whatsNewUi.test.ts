// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/Popup';
import { Settings } from '../src/renderer/Settings';

import { demo, element, press } from './demoScreen';
import { render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each([
    ['ru', 'История обновлений', 'Показывать новинки после обновления', 'Важно для клиентов MCP'],
    ['en', 'Update history', 'Show what’s new after updates', 'Important for MCP clients'],
])(
    'keeps offline history accessible after opting out in %s',
    async (lang, history, label, heading) => {
        // Arrange
        const { api, snap } = await demo(`lang=${lang}&news=1&update=available`);
        const save = vi.spyOn(api, 'setWhatsNew');
        await render(h(Settings, { snap }));

        // Act
        await press('.news-settings .switch');
        const changed = await api.getSnapshot();
        await render(h(Settings, { snap: changed }));
        await press('.news-settings .btn');
        const titles = Array.from(
            document.querySelectorAll('.news-history summary'),
            (el) => el.textContent,
        );
        const changes = element('.news-history').textContent;
        const dialog = element('.news-settings dialog').getAttribute('aria-label');
        const toggle = element('.news-settings .switch');
        await render(h(Popup, { snap: changed }));

        // Assert
        expect(save).toHaveBeenCalledExactlyOnceWith(false);
        expect(toggle.getAttribute('aria-label')).toBe(label);
        expect(toggle.getAttribute('aria-checked')).toBe('false');
        expect(dialog).toBe(history);
        expect(titles[0]).toBe(`OWA Widget ${snap.version}`);
        expect(titles).toContain('OWA Widget 1.13.0');
        expect(titles).not.toContain('OWA Widget 1.4.1');
        expect(changes).toContain(heading);
        expect(changed.updateNotice).toEqual(snap.updateNotice);
        expect(document.querySelector('.news-card')).toBeNull();
        expect(element('.update-banner')).toBeTruthy();
    },
);

it('keeps keyboard focus in release details and closes them on meeting navigation', async () => {
    // Arrange
    const { snap, api } = await demo('news=1&lang=en');
    const open = vi.spyOn(api, 'onOpenEvent');
    await render(h(Popup, { snap }));
    await press('.news-actions .btn');
    const modal = element('dialog[open]');

    // Act
    await act(async () => {
        modal.dispatchEvent(
            new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, key: 'f', code: 'KeyF' }),
        );
    });
    const stillOpen = document.querySelector('dialog[open]');
    const count = modal.querySelectorAll('details').length;
    await act(async () => {
        for (const [notify] of open.mock.calls) notify(snap.events[2].id);
    });

    // Assert
    expect(stillOpen).toBe(modal);
    expect(count).toBe(1);
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(element('.detail')).toBeTruthy();
});

it('collapses the highlights and dismisses only the current release', async () => {
    // Arrange
    const { snap, api } = await demo('news=1&lang=ru');
    const dismiss = vi.spyOn(api, 'dismissWhatsNew');
    await render(h(Popup, { snap }));

    // Act
    await press('.news-heading');
    const collapsed = element('.news-heading').getAttribute('aria-expanded');
    await press('.news-actions .primary');
    await render(h(Popup, { snap: await api.getSnapshot() }));

    // Assert
    expect(collapsed).toBe('false');
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(snap.version);
    expect(document.querySelector('.news-card')).toBeNull();
});

it('keeps the card available after a failed dismissal', async () => {
    // Arrange
    const { snap, api } = await demo('news=1');
    vi.spyOn(api, 'dismissWhatsNew').mockRejectedValue(new Error('disk full'));
    await render(h(Popup, { snap }));

    // Act
    await press('.news-actions .primary');

    // Assert
    expect(element('.news-card [role=alert]').textContent).toContain('disk full');
    expect(element('.news-actions .primary')).toBeTruthy();
});
