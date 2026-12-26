// @vitest-environment jsdom
import { act, createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { MeetingNote } from '../src/renderer/meeting-note';
import { type OwaApi } from '../src/shared/types';

import { render, t, typeText } from './uiWidget';

const api = vi.hoisted(() => ({
    getNote: vi.fn<OwaApi['getNote']>(),
    setNote: vi.fn<OwaApi['setNote']>(),
}));
vi.mock('../src/renderer/api', () => ({ api }));

beforeEach(() => {
    vi.useFakeTimers();
    api.getNote.mockResolvedValue('');
    api.setNote.mockResolvedValue(undefined);
});

async function openNote(eventId: string) {
    await render(createElement(MeetingNote, { eventId, t }));
    return document.querySelector('textarea')!;
}

const status = () => document.querySelector('[role=status]')?.textContent;

it('does not replace the current note with a late response from another meeting', async () => {
    // Arrange
    const slow = Promise.withResolvers<string>();
    api.getNote.mockReturnValueOnce(slow.promise).mockResolvedValueOnce('Current');

    // Act
    const loading = (await openNote('old')).disabled;
    const field = await openNote('new');
    const { disabled } = field;
    await act(async () => slow.resolve('Old'));

    // Assert
    expect(loading).toBe(true);
    expect(disabled).toBe(false);
    expect(field.value).toBe('Current');
    expect(api.setNote).not.toHaveBeenCalled();
});

it('debounces typing and reports success only after persistence finishes', async () => {
    // Arrange
    const save = Promise.withResolvers<void>();
    api.setNote.mockReturnValueOnce(save.promise);
    const field = await openNote('review');

    // Act
    await typeText(field, 'First');
    await act(async () => {
        vi.advanceTimersByTime(500);
    });
    await typeText(field, 'Final');
    await act(async () => {
        vi.advanceTimersByTime(500);
    });
    const earlySave = api.setNote.mock.calls.length;
    await act(async () => {
        vi.runOnlyPendingTimers();
    });
    const saving = status();
    await act(async () => save.resolve());

    // Assert
    expect(earlySave).toBe(0);
    expect(api.setNote).toHaveBeenCalledExactlyOnceWith('review', 'Final');
    expect(saving).toBe(t.noteSaving);
    expect(status()).toBe(t.noteSaved);
});

it('flushes a pending edit to the original event exactly once on navigation', async () => {
    // Arrange
    const first = await openNote('first');
    await typeText(first, 'Private note');

    // Act
    const second = await openNote('second');
    const initial = second.value;
    await act(async () => {
        vi.runOnlyPendingTimers();
    });

    // Assert
    expect(initial).toBe('');
    expect(api.setNote).toHaveBeenCalledExactlyOnceWith('first', 'Private note');
    expect(api.setNote).toHaveBeenCalledTimes(1);
});

it('saves an explicit deletion on blur and cancels the queued write', async () => {
    // Arrange
    api.getNote.mockResolvedValueOnce('Remove me');
    const field = await openNote('review');
    field.focus();

    // Act
    await typeText(field, '');
    await act(async () => field.blur());
    await act(async () => {
        vi.runOnlyPendingTimers();
    });

    // Assert
    expect(api.setNote).toHaveBeenCalledExactlyOnceWith('review', '');
    expect(api.setNote).toHaveBeenCalledTimes(1);
});

it('keeps unsaved text on error and clears the warning after the next edit succeeds', async () => {
    // Arrange
    api.setNote.mockRejectedValueOnce(
        new Error("Error invoking remote method 'owa:setNote': Error: Disk full"),
    );
    const field = await openNote('review');

    // Act
    await typeText(field, 'Draft');
    await act(async () => {
        vi.runOnlyPendingTimers();
    });
    const error = status();
    const message = document.body.textContent;
    const draft = field.value;
    await typeText(field, 'Updated');
    await act(async () => {
        vi.runOnlyPendingTimers();
    });

    // Assert
    expect(error).toBe(t.noteFailed);
    expect(message).toContain('Disk full');
    expect(message).not.toContain('owa:setNote');
    expect(draft).toBe('Draft');
    expect(api.setNote).toHaveBeenLastCalledWith('review', 'Updated');
    expect(status()).toBe(t.noteSaved);
    expect(document.body.textContent).not.toContain('Disk full');
});
