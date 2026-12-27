// @vitest-environment jsdom
import { act, createElement } from 'react';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';

import { Create } from '../src/renderer/create';
import {
    type CreateMeetingPrefill,
    type CreateMeetingResult,
    type OwaApi,
    type PersonSuggestion,
} from '../src/shared/types';

import { button, check, click, key, render, snapshot, t, typeText } from './uiWidget';

const api = vi.hoisted(() => ({
    getCreatePrefill: vi.fn<OwaApi['getCreatePrefill']>(),
    onCreatePrefill: vi.fn<OwaApi['onCreatePrefill']>(),
    getMeetingTemplates: vi.fn<OwaApi['getMeetingTemplates']>(),
    getFrequent: vi.fn<OwaApi['getFrequent']>(),
    conference: vi.fn<OwaApi['conference']>(),
    resolvePeople: vi.fn<OwaApi['resolvePeople']>(),
    getAvailability: vi.fn<OwaApi['getAvailability']>(),
    createMeeting: vi.fn<OwaApi['createMeeting']>(),
    editMeeting: vi.fn<OwaApi['editMeeting']>(),
    closeWindow: vi.fn<OwaApi['closeWindow']>(),
}));
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

// jsdom lacks the modal dialog methods. Only emulate the open state used by the form.
const dialog = HTMLDialogElement.prototype;
if (!dialog.showModal) {
    dialog.showModal = function showModal() {
        this.open = true;
    };
    dialog.close = function close() {
        this.open = false;
    };
    afterAll(() => {
        Reflect.deleteProperty(dialog, 'showModal');
        Reflect.deleteProperty(dialog, 'close');
    });
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-11T09:00:00+03:00'));
    api.onCreatePrefill.mockReturnValue(vi.fn());
    api.getMeetingTemplates.mockResolvedValue([]);
    api.getFrequent.mockResolvedValue({ people: [], places: [] });
    api.conference.mockResolvedValue(null);
    api.resolvePeople.mockResolvedValue([]);
    api.closeWindow.mockResolvedValue(undefined);
});

async function openForm(prefill?: CreateMeetingPrefill) {
    api.getCreatePrefill.mockResolvedValue(prefill ?? { title: 'Review' });
    await render(createElement(Create, { snap: snapshot() }));
    const [required, optional] = document.querySelectorAll<HTMLInputElement>('[role=combobox]');
    return { required, optional, title: document.querySelector<HTMLInputElement>('#cm-title')! };
}

it('blocks missing titles and incomplete recipients before any availability check', async () => {
    // Arrange
    const { title, required } = await openForm({ title: '  ' });

    // Act
    await click(t.saveMeeting);
    const focused = document.activeElement;
    const invalid = title.getAttribute('aria-invalid');
    await typeText(title, 'Review');
    await typeText(required, 'bob@');
    await key(required, 'Enter', true);

    // Assert
    expect(focused).toBe(title);
    expect(invalid).toBe('true');
    expect(document.body.textContent).toContain(t.peopleBadAddress('bob@'));
    expect(api.getAvailability).not.toHaveBeenCalled();
    expect(api.createMeeting).not.toHaveBeenCalled();
});

it('ignores late directory results and picks the current suggestion with the keyboard', async () => {
    // Arrange
    const stale = Promise.withResolvers<PersonSuggestion[]>();
    const bob = { name: 'Bob Lee', email: 'bob@example.org' };
    api.resolvePeople.mockReturnValueOnce(stale.promise).mockResolvedValueOnce([bob]);
    const { required } = await openForm();
    await act(async () => required.focus());

    // Act
    await typeText(required, 'al');
    await act(async () => {
        vi.advanceTimersByTime(250);
    });
    await typeText(required, 'bo');
    await act(async () => {
        vi.advanceTimersByTime(250);
    });
    await act(async () => stale.resolve([{ name: 'Alice', email: 'alice@example.org' }]));
    const option = document.querySelector('[role=option]')?.textContent;
    const results = document.body.textContent;
    await key(required, 'ArrowDown');
    const selected = required.getAttribute('aria-activedescendant');
    const activeOption = document.querySelector('[aria-selected=true]')?.id;
    await key(required, 'Enter');
    const afterSelection = required.value;
    const removeButton = button(t.peopleRemove(bob.email));
    const sent = api.createMeeting.mock.calls.length;
    await key(required, 'Backspace');

    // Assert
    expect(api.resolvePeople).toHaveBeenLastCalledWith('bo', 'work');
    expect(option).toContain(bob.email);
    expect(results).not.toContain('alice@example.org');
    expect(selected).toBe(activeOption);
    expect(afterSelection).toBe('');
    expect(removeButton).toBeDefined();
    expect(sent).toBe(0);
    expect(document.body.textContent).not.toContain(bob.email);
});

it('uses the first Escape for suggestions and the next one for the window', async () => {
    // Arrange
    const { required } = await openForm();
    await act(async () => required.focus());

    // Act
    await typeText(required, 'ann');
    const expanded = required.getAttribute('aria-expanded');
    await key(required, 'Escape');
    const dismissed = required.getAttribute('aria-expanded');
    const earlyClose = api.closeWindow.mock.calls.length;
    await key(required, 'Escape');

    // Assert
    expect(expanded).toBe('true');
    expect(dismissed).toBe('false');
    expect(earlyClose).toBe(0);
    expect(api.closeWindow).toHaveBeenCalledTimes(1);
});

it('moves a recipient between lists and requires review when availability fails', async () => {
    // Arrange
    api.getAvailability.mockRejectedValue(new Error('Offline'));
    api.createMeeting.mockResolvedValue({ status: 'cancelled' });
    const { required, optional } = await openForm();

    // Act
    await typeText(required, 'Sam@example.org;');
    await typeText(optional, 'sam@example.org;');
    await typeText(required, 'alex@example.org');
    await key(required, 'Enter', true);
    const warning = document.querySelector('dialog[open]')?.textContent;
    await click('Back to draft');
    const earlySend = api.createMeeting.mock.calls.length;
    const draft = required.value;
    await click(t.sendInvitations);
    await click('Continue to confirmation');

    // Assert
    expect(api.getAvailability).toHaveBeenCalledWith(
        expect.objectContaining({ emails: ['alex@example.org', 'sam@example.org'] }),
        'work',
    );
    expect(warning).toContain('Unknown availability');
    expect(earlySend).toBe(0);
    expect(draft).toBe('alex@example.org');
    expect(api.createMeeting).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            requiredAttendees: ['alex@example.org'],
            optionalAttendees: ['sam@example.org'],
        }),
        'work',
    );
    expect(document.body.textContent).toContain(t.createCancelledNote);
    expect(api.closeWindow).not.toHaveBeenCalled();
});

it('sends once while confirmation is pending and closes only after success', async () => {
    // Arrange
    const pending = Promise.withResolvers<CreateMeetingResult>();
    api.createMeeting.mockReturnValueOnce(pending.promise);
    const { title } = await openForm({ title: '  Budget  ' });

    // Act
    await click(t.saveMeeting);
    await key(title, 'Enter', true);
    const earlyClose = api.closeWindow.mock.calls.length;
    await act(async () => pending.resolve({ status: 'created', invited: 0 }));
    const heading = document.querySelector('h1')?.textContent;
    await act(async () => {
        vi.runOnlyPendingTimers();
    });

    // Assert
    expect(api.createMeeting).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ title: 'Budget' }),
        'work',
    );
    expect(earlyClose).toBe(0);
    expect(heading).toBe(t.createdTitle);
    expect(api.closeWindow).toHaveBeenCalledTimes(1);
});

it('does not close a new draft when the previous save completes late', async () => {
    // Arrange
    const pending = Promise.withResolvers<CreateMeetingResult>();
    api.createMeeting.mockReturnValueOnce(pending.promise);
    const { title } = await openForm();

    // Act
    await click(t.saveMeeting);
    const [replace] = api.onCreatePrefill.mock.calls[0];
    await act(async () => replace({ title: 'Next meeting' }));
    await act(async () => pending.resolve({ status: 'created', invited: 0 }));
    await act(async () => {
        vi.runOnlyPendingTimers();
    });

    // Assert
    expect(api.createMeeting).toHaveBeenCalledTimes(1);
    expect(title.value).toBe('Next meeting');
    expect(button(t.saveMeeting).disabled).toBe(false);
    expect(api.closeWindow).not.toHaveBeenCalled();
});

it('edits only the selected occurrence with its original version and allows retry', async () => {
    // Arrange
    api.editMeeting
        .mockRejectedValueOnce(new Error('Version changed'))
        .mockResolvedValueOnce({ status: 'updated', invited: 0 });
    const { title } = await openForm({
        title: 'Review',
        editId: 'occurrence',
        editChangeKey: 'v1',
        editRecurring: true,
    });

    // Act
    await typeText(title, 'Rescheduled');
    await click(t.editSave);
    const firstEdit = api.editMeeting.mock.calls.slice();
    const error = document.body.textContent;
    const savedTitle = title.value;
    await click(t.editSave);

    // Assert
    expect(firstEdit).toEqual([
        [
            expect.objectContaining({
                id: 'occurrence',
                title: 'Rescheduled',
                recurrence: { kind: 'none' },
            }),
            'v1',
        ],
    ]);
    expect(error).toContain('Version changed');
    expect(savedTitle).toBe('Rescheduled');
    expect(document.querySelector('h1')?.textContent).toBe(t.editDone);
    expect(api.createMeeting).not.toHaveBeenCalled();
});

it('sends private time off through the inclusive last day as an exclusive local midnight', async () => {
    // Arrange
    api.createMeeting.mockResolvedValueOnce({ status: 'created', invited: 0 });
    await openForm({});

    // Act
    await click('Time off');
    await check('.create-more input[type=checkbox]');
    const timeInput = document.querySelector('input[type=time]');
    const [, through] = document.querySelectorAll<HTMLInputElement>('input[type=date]');
    await typeText(through, '2027-01-13');
    await click(t.saveMeeting);

    // Assert
    expect(timeInput).toBeNull();
    expect(api.createMeeting).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            title: 'Vacation',
            isAllDay: true,
            isPrivate: true,
            showAs: 'oof',
            start: '2027-01-10T21:00:00.000Z',
            end: '2027-01-13T21:00:00.000Z',
        }),
        'work',
    );
});

it('clears the missing subject alert as soon as the subject is corrected', async () => {
    const { title } = await openForm({ title: '' });
    await click(t.saveMeeting);
    expect(document.body.textContent).toContain(t.titleRequired);
    await typeText(title, ' '.repeat(3));
    expect(document.body.textContent).toContain(t.titleRequired);
    await typeText(title, 'Updated subject');
    expect(document.body.textContent).not.toContain(t.titleRequired);
});
