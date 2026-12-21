// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Create } from '../src/renderer/Create';

import { demo, element, press, tick } from './demoScreen';
import { click, key, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it('submits the earlier end time on the next local date', async () => {
    // Arrange
    const { api, snap } = await demo();
    const save = vi.spyOn(api, 'createMeeting');
    const close = vi.spyOn(api, 'closeWindow');
    await render(h(Create, { snap }));

    // Act
    await typeText(element<HTMLInputElement>('input[placeholder="Meeting title"]'), 'Late shift');
    await typeText(element<HTMLInputElement>('input[type=date]'), '2027-01-15');
    await typeText(element<HTMLInputElement>('input[type=time]'), '23:30');
    await typeText(element<HTMLInputElement>('input[type=time]', 1), '00:15');
    await click('Save to calendar');
    await tick();
    await press('.create-done button');

    // Assert
    expect(save.mock.calls[0][0]).toMatchObject({
        start: new Date(2027, 0, 15, 23, 30).toISOString(),
        end: new Date(2027, 0, 16, 0, 15).toISOString(),
    });
    expect(close).toHaveBeenCalledOnce();
});

it('supports composing and choosing a person using the mouse', async () => {
    // Arrange
    const { snap } = await demo();
    await render(h(Create, { snap }));
    const input = element<HTMLInputElement>('.people input');
    const mouse = async (selector: string, type: string) => {
        await act(async () => {
            element(selector).dispatchEvent(
                new MouseEvent(type, { bubbles: true, cancelable: true }),
            );
        });
    };

    // Act
    await mouse('.chips-field', 'mousedown');
    await typeText(input, 'Maria');
    await tick();
    await act(async () => {
        input.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
        );
    });
    const editing = input.value;
    await mouse('.suggest-item', 'mouseover');
    await mouse('.suggest-item', 'mousedown');

    // Assert
    expect(editing).toBe('Maria');
    expect(element('.chip').textContent).toContain('@');
    expect(input.value).toBe('');
});

it('shows directory failures as no matches and commits a valid address on blur', async () => {
    // Arrange
    const { api, snap } = await demo();
    vi.spyOn(api, 'resolvePeople').mockRejectedValue(new Error('offline'));
    await render(h(Create, { snap }));
    const input = element<HTMLInputElement>('.people input');
    await act(async () => input.focus());

    // Act
    await typeText(input, 'unknownxyz');
    await tick();
    const message = element('.suggest-note').textContent;
    await key(input, 'ArrowDown');
    await key(input, 'Enter');
    const invalid = element('.people-msg').textContent;
    await typeText(input, 'user@example.org');
    await act(async () => input.blur());

    // Assert
    expect(message).toContain(t.peopleNoMatch);
    expect(invalid).toContain('unknownxyz');
    expect(element('.chip').textContent).toContain('user@example.org');
});

it('refuses to submit an oversized attendee list', async () => {
    // Arrange
    const { api, snap } = await demo();
    const save = vi.spyOn(api, 'createMeeting');
    await render(h(Create, { snap }));
    const input = element<HTMLInputElement>('.people input');
    const list = Array.from({ length: 130 }, (_, i) => `guest${i}@example.org`).join(';');

    // Act
    await typeText(input, `${list};`);
    const problem = element('.people-msg').textContent;
    await click(t.cancel);

    // Assert
    expect(problem).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
});
