// @vitest-environment jsdom
import { act, createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { Detail } from '../src/renderer/detail';
import { NumberField } from '../src/renderer/number-field';
import { EMPTY_MEETING } from '../src/shared/meeting-extras';

import { meeting, render, t, typeText } from './uiWidget';

const api = vi.hoisted(() => ({
    getDetails: vi.fn(),
    getMeetingExtras: vi.fn(),
    getNote: vi.fn(),
    getPreparation: vi.fn(),
}));
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

it('reloads the open card when the meeting gets a new version', async () => {
    // Arrange
    api.getMeetingExtras.mockResolvedValue(EMPTY_MEETING);
    api.getNote.mockResolvedValue('');
    api.getDetails
        .mockResolvedValueOnce({ attendees: [], bodyText: 'Old agenda' })
        .mockResolvedValueOnce({ attendees: [], bodyText: 'New agenda' })
        .mockRejectedValue(new Error('offline'));
    const card = (changeKey: string) =>
        createElement(Detail, {
            account: 'work',
            event: { ...meeting, changeKey },
            events: [],
            t,
            lang: 'en',
            onClose: vi.fn(),
            onJoin: vi.fn(),
            toast: vi.fn(),
        });

    // Act
    await render(card('1'));
    await render(card('2'));
    await render(card('3'));

    // Assert
    expect(api.getDetails).toHaveBeenCalledTimes(3);
    expect(document.body.textContent).toContain('New agenda'); // kept when a reload fails
    expect(document.body.textContent).not.toContain('Old agenda');
});

it('keeps the standard field style when a number input has a custom width', async () => {
    await render(
        createElement(NumberField, {
            className: 'repeat-count',
            value: 3,
            min: 1,
            max: 10,
            onChange: vi.fn(),
        }),
    );
    expect(document.querySelector('input.field.repeat-count')).not.toBeNull();
});

it('does not take an unfinished number for a value', async () => {
    // Arrange
    const onChange = vi.fn();
    await render(createElement(NumberField, { value: 5, min: -1, max: 60, onChange }));
    const input = document.querySelector('input')!;

    // Act
    await typeText(input, '');
    const empty = input.value;
    await typeText(input, '-1');
    await typeText(input, '99');
    await act(async () => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));

    // Assert
    expect(empty).toBe('');
    expect(onChange.mock.calls).toEqual([[-1], [60]]);
    expect(input.value).toBe('5');
});
