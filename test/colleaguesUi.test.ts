// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { Popup } from '../src/renderer/Popup';
import { DEFAULT_PREFERENCES } from '../src/shared/meetingExtras';

import { button, click, render, snapshot, t, typeText } from './uiWidget';

const api = vi.hoisted(() => ({
    onPopupShown: vi.fn(),
    onOpenEvent: vi.fn(),
    onPaletteRequested: vi.fn(),
    saveExtraPreferences: vi.fn(),
    resolvePeople: vi.fn(),
    getAvailability: vi.fn(),
    openColleagueRoom: vi.fn(),
}));
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));
const person = { email: 'alex@example.org', name: 'Alex', room: 'https://meet.example.org/alex' };
const field = (label: string) =>
    document.querySelector<HTMLInputElement>(`input[aria-label="${CSS.escape(label)}"]`)!;
const tick = async (ms = 400) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
const title = 'Favorite colleagues';
beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 11, 10));
    vi.stubGlobal(
        'ResizeObserver',
        class {
            observe = vi.fn();
            disconnect = vi.fn();
        },
    );
    api.resolvePeople.mockResolvedValue([{ email: person.email, name: person.name }]);
    api.saveExtraPreferences.mockResolvedValue(undefined);
    api.getAvailability.mockResolvedValue({
        start: '2027-01-11T10:00:00',
        end: '2027-01-11T11:00:00',
        slotMinutes: 30,
        people: [{ email: person.email, digits: '20' }],
    });
});
it('adds a colleague from directory results and edits or removes the saved room from the tray', async () => {
    const snap = snapshot();
    await render(h(Popup, { snap }));
    await click(title);
    await typeText(field('Name or email'), 'Alex');
    await tick();
    expect(api.resolvePeople).toHaveBeenCalledWith('Alex', 'work');
    await click('Alex · alex@example.org');
    await typeText(field('Personal room'), person.room);
    await click('Add colleague');
    expect(api.saveExtraPreferences).toHaveBeenCalledWith('work', { colleagues: [person] });
    snap.extraPreferences = { ...DEFAULT_PREFERENCES, colleagues: [person] };
    await render(h(Popup, { snap }));
    await click('Edit alex@example.org');
    await typeText(field('Personal room'), '');
    await click(t.save);
    expect(api.saveExtraPreferences).toHaveBeenLastCalledWith('work', {
        colleagues: [{ name: 'Alex', email: person.email }],
    });
    await click('Edit alex@example.org');
    await click('Remove from favorites');
    expect(api.saveExtraPreferences).toHaveBeenLastCalledWith('work', { colleagues: [] });
});

it('only checks availability while expanded and visible, shows the free slot and opens the saved room', async () => {
    const snap = snapshot();
    snap.extraPreferences = { ...DEFAULT_PREFERENCES, colleagues: [person] };
    api.openColleagueRoom.mockResolvedValue(undefined);
    await render(h(Popup, { snap }));
    await tick();
    expect(api.getAvailability).not.toHaveBeenCalled();
    await click(title);
    await tick();
    expect(api.getAvailability).toHaveBeenCalledWith(
        expect.objectContaining({ emails: [person.email] }),
        'work',
    );
    expect(document.body.textContent).toContain(t.availStatus.busy);
    expect(document.body.textContent).toContain('Free 10:30–11:00');
    await click('Open room for Alex');
    expect(api.openColleagueRoom).toHaveBeenCalledWith('work', person.email, person.room);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await tick(121_000);
    expect(api.getAvailability).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(false);
    await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await tick();
    expect(api.getAvailability).toHaveBeenCalledTimes(2);
    hidden.mockRestore();
    await click(title);
    await tick(121_000);
    expect(api.getAvailability).toHaveBeenCalledTimes(2);
});
it('clears the previous account on switch and allows retry after an availability error', async () => {
    const snap = snapshot();
    snap.extraPreferences = { ...DEFAULT_PREFERENCES, colleagues: [person] };
    api.getAvailability.mockRejectedValueOnce(new Error('offline'));
    await render(h(Popup, { snap }));
    await click(title);
    await tick();
    expect(document.body.textContent).toContain('offline');
    await click('Refresh availability');
    await tick();
    expect(document.body.textContent).toContain(t.availStatus.busy);
    await render(
        h(Popup, {
            snap: {
                ...snapshot(),
                selectedAccountId: 'other',
                participantGroups: { account: 'other', groups: [] },
            },
        }),
    );
    expect(document.body.innerHTML).not.toContain(person.email);
    expect(button(title).getAttribute('aria-expanded')).toBe('false');
});

it('keeps unsaved input for correction, rejects a duplicate, and supports a contact without a room', async () => {
    const snap = snapshot();
    snap.extraPreferences = { ...DEFAULT_PREFERENCES, colleagues: [person] };
    await render(h(Popup, { snap }));
    await click(title);
    await click('Add colleague');
    await typeText(field('Name or email'), 'Alex@EXAMPLE.ORG');
    await click('Add colleague');
    expect(document.body.textContent).toContain('Already in favorites');
    await typeText(field('Name or email'), 'friend@example.org');
    await typeText(field('Personal room'), 'http://example.org');
    await click('Add colleague');
    expect(document.body.textContent).toContain('Enter an HTTPS link');
    expect(api.saveExtraPreferences).not.toHaveBeenCalled();
    await typeText(field('Personal room'), '');
    api.saveExtraPreferences.mockRejectedValueOnce(new Error('disk full'));
    await click('Add colleague');
    expect(document.body.textContent).toContain('disk full');
    expect(field('Name or email').value).toBe('friend@example.org');
    await click('Add colleague');
    expect(api.saveExtraPreferences).toHaveBeenLastCalledWith('work', {
        colleagues: [person, { email: 'friend@example.org' }],
    });
});

it('distinguishes a free evening from the next free workday slot', async () => {
    vi.setSystemTime(new Date(2027, 0, 11, 21));
    const snap = snapshot();
    snap.extraPreferences = { ...DEFAULT_PREFERENCES, colleagues: [person] };
    api.getAvailability.mockResolvedValue({
        start: '2027-01-11T00:00:00',
        end: '2027-01-13T00:00:00',
        slotMinutes: 30,
        people: [{ email: person.email, digits: '0'.repeat(96) }],
    });
    await render(h(Popup, { snap }));
    await click(title);
    await tick();
    expect(document.body.textContent).toContain('Free · Next slot Tue 12 Jan');
});
