// @vitest-environment jsdom
import { act, createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { MeetingNote } from '../src/renderer/MeetingNote';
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
    const slow = Promise.withResolvers<string>();
    api.getNote.mockReturnValueOnce(slow.promise).mockResolvedValueOnce('Current');
    expect((await openNote('old')).disabled).toBe(true);
    const field = await openNote('new');
    expect(field.disabled).toBe(false);
    await act(async () => slow.resolve('Old'));
    expect(field.value).toBe('Current');
    expect(api.setNote).not.toHaveBeenCalled();
});

it('debounces typing and reports success only after persistence finishes', async () => {
    const save = Promise.withResolvers<void>();
    api.setNote.mockReturnValueOnce(save.promise);
    const field = await openNote('review');
    await typeText(field, 'First');
    await act(async () => {
        vi.advanceTimersByTime(500);
    });
    await typeText(field, 'Final');
    await act(async () => {
        vi.advanceTimersByTime(500);
    });
    expect(api.setNote).not.toHaveBeenCalled();
    await act(async () => {
        vi.runOnlyPendingTimers();
    });
    expect(api.setNote).toHaveBeenCalledExactlyOnceWith('review', 'Final');
    expect(status()).toBe(t.noteSaving);
    await act(async () => save.resolve());
    expect(status()).toBe(t.noteSaved);
});

it('flushes a pending edit to the original event exactly once on navigation', async () => {
    const first = await openNote('first');
    await typeText(first, 'Private note');
    const second = await openNote('second');
    expect(second.value).toBe('');
    expect(api.setNote).toHaveBeenCalledExactlyOnceWith('first', 'Private note');
    await act(async () => {
        vi.runOnlyPendingTimers();
    });
    expect(api.setNote).toHaveBeenCalledTimes(1);
});

it('saves an explicit deletion on blur and cancels the queued write', async () => {
    api.getNote.mockResolvedValueOnce('Remove me');
    const field = await openNote('review');
    field.focus();
    await typeText(field, '');
    await act(async () => field.blur());
    expect(api.setNote).toHaveBeenCalledExactlyOnceWith('review', '');
    await act(async () => {
        vi.runOnlyPendingTimers();
    });
    expect(api.setNote).toHaveBeenCalledTimes(1);
});

it('keeps unsaved text on error and clears the warning after the next edit succeeds', async () => {
    api.setNote.mockRejectedValueOnce(
        new Error("Error invoking remote method 'owa:setNote': Error: Disk full"),
    );
    const field = await openNote('review');
    await typeText(field, 'Draft');
    await act(async () => {
        vi.runOnlyPendingTimers();
    });
    expect(status()).toBe(t.noteFailed);
    expect(document.body.textContent).toContain('Disk full');
    expect(document.body.textContent).not.toContain('owa:setNote');
    expect(field.value).toBe('Draft');
    await typeText(field, 'Updated');
    await act(async () => {
        vi.runOnlyPendingTimers();
    });
    expect(api.setNote).toHaveBeenLastCalledWith('review', 'Updated');
    expect(status()).toBe(t.noteSaved);
    expect(document.body.textContent).not.toContain('Disk full');
});
