// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Create } from '../src/renderer/create';

import { choose, demo, element, press, tick } from './demoScreen';
import { click, key, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

async function draft() {
    const { api, snap } = await demo();
    await render(h(Create, { snap }));
    await tick();
    const input = element<HTMLInputElement>('.people input');
    await act(async () => input.focus());
    return { api, input };
}
it.each(['Enter', 'Tab'])(
    'selects a directory suggestion with %s and removes it with Backspace',
    async (confirm) => {
        // Arrange
        const { input } = await draft();

        // Act
        await typeText(input, 'Maria');
        await tick();
        await key(input, 'ArrowDown');
        await key(input, 'ArrowUp');
        await key(input, 'ArrowDown');
        const selected = element('.suggest-item.active').textContent;
        await key(input, confirm);
        const chip = element('.chip').textContent;
        await key(input, 'Backspace');

        // Assert
        expect(selected).toContain('Maria');
        expect(chip).toContain('m.sokolova@example.com');
        expect(document.querySelector('.chip')).toBeNull();
        expect(input.value).toBe('');
    },
);

it('keeps invalid pasted pieces and commits complete addresses', async () => {
    // Arrange
    const { input } = await draft();
    const paste = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
        clipboardData: { getData: () => 'first@example.org; bad@' },
    });

    // Act
    await act(async () => {
        input.dispatchEvent(paste);
    });
    const error = element('.people-msg').textContent;
    const invalid = input.value;
    await typeText(input, 'second@example.org, third@example.org');
    await key(input, 'Tab');

    // Assert
    expect(paste.defaultPrevented).toBe(true);
    expect(invalid).toContain('bad@');
    expect(error).toContain('bad@');
    expect(document.querySelectorAll('.chip')).toHaveLength(3);
    expect(input.value).toBe('');
});

it('dismisses suggestions before Escape reaches the create window', async () => {
    // Arrange
    const { input, api } = await draft();
    const close = vi.spyOn(api, 'closeWindow');

    // Act
    await typeText(input, 'Maria');
    await tick();
    const shown = document.querySelectorAll('.suggest-item').length;
    await key(input, 'Escape');

    // Assert
    expect(shown).toBeGreaterThan(0);
    expect(document.querySelector('.suggest-item')).toBeNull();
    expect(close).not.toHaveBeenCalled();
    expect(input.value).toBe('Maria');
});

it('ignores a stale directory result after the text is cleared', async () => {
    // Arrange
    const { input, api } = await draft();
    const pending = Promise.withResolvers<Array<{ name: string; email: string }>>();
    const request = vi.spyOn(api, 'resolvePeople').mockReturnValueOnce(pending.promise);

    // Act
    await typeText(input, 'other');
    await tick();
    await typeText(input, '');
    pending.resolve([{ name: 'Other', email: 'other@example.org' }]);
    await tick();

    // Assert
    expect(request).toHaveBeenCalledOnce();
    expect(document.querySelector('.suggest-item')).toBeNull();
    expect(document.querySelector('.chip')).toBeNull();
});

it('adds recent people and places to the current invitation', async () => {
    // Arrange
    await draft();

    // Act
    await click('Add: Maria Sokolova');
    await click('Place: Coffee station by the elevators');
    const recipient = element('.chip').textContent;
    const place = element<HTMLInputElement>('input[placeholder="Room or call link"]').value;
    await press('.chip button');

    // Assert
    expect(recipient).toContain('m.sokolova@example.com');
    expect(place).toBe('Coffee station by the elevators');
    expect(document.querySelector('.chip')).toBeNull();
});

it('switches from a timed lunch to all-day leave with private visibility', async () => {
    // Arrange
    await draft();

    // Act
    await click('Lunch');
    const lunch = element<HTMLSelectElement>('[aria-label="Availability status"]').value;
    await click('Time off');
    await press('.create-more input[type=checkbox]');
    const leave = element<HTMLSelectElement>('[aria-label="Availability status"]').value;
    const dates = Array.from(
        document.querySelectorAll<HTMLInputElement>('input[type=date]'),
        (field) => field.labels?.[0]?.textContent,
    );
    await press('.when-all-day input');
    await choose('[aria-label="Availability status"]', 'tentative');

    // Assert
    expect(lunch).toBe('busy');
    expect(leave).toBe('oof');
    expect(dates).toEqual(['Start date', 'Through date (inclusive)']);
    expect(document.querySelectorAll('input[type=time]')).toHaveLength(2);
    expect(element<HTMLSelectElement>('[aria-label="Availability status"]').value).toBe(
        'tentative',
    );
});
