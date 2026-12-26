// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Create } from '../src/renderer/create';
import { MeetingDescription } from '../src/renderer/meeting-description';
import { Popup } from '../src/renderer/popup';
import { Settings } from '../src/renderer/settings';
import { useAvailability } from '../src/renderer/use-availability';
import { participantGroupAccount } from '../src/shared/participant-groups';
import { MAX_MEETING_ATTENDEES } from '../src/shared/validate';

import { demo, element, tick } from './demoScreen';
import { click, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each(['', ' more information'])(
    'preserves long descriptions across the linkification cutoff %#',
    async (suffix) => {
        // Arrange
        const leading = `${'a'.repeat(4996)} https://example.org/meeting`;
        const body = leading + suffix;

        // Act
        await render(
            h(MeetingDescription, {
                lang: 'en',
                previousText: undefined,
                body,
                t,
                failed: false,
                details: { attendees: [] },
                required: [],
                optional: [],
                visible: [],
                visibleOptional: [],
                COLLAPSE: 3,
                setShowAll: vi.fn(),
                showAll: false,
                setShowAllOptional: vi.fn(),
                showAllOptional: false,
            }),
        );

        // Assert
        expect(element('.body-text').textContent).toBe(body);
        if (suffix)
            expect(element<HTMLAnchorElement>('.body-text a').href).toBe(
                'https://example.org/meeting',
            );
    },
);

it('labels the current user, shortens long lists and ignores a request from an old week', async () => {
    // Arrange
    const { api, snap } = await demo();
    const search = vi.spyOn(api, 'getAvailability');
    const create = vi.spyOn(api, 'openCreateMeeting');
    let view!: ReturnType<typeof useAvailability>;
    function Search() {
        view = useAvailability({ ...snap, demo: false, sync: { phase: 'ok' } });
        return null;
    }
    await render(h(Search));
    await tick();
    const self = view.grid.people.find((p) => p.self)!;
    const week = view.request;
    const calls = search.mock.calls.length;

    // Act
    const short = view.names([self.email]);
    const summary = view.names([self.email, 'a@example.org', 'b@example.org', 'c@example.org']);
    await act(async () => view.shiftWeek(1));
    await act(async () => view.run(week));
    await act(async () => view.create());

    // Assert
    expect(short).toBe(t.availMe);
    expect(summary).toBe(
        `${[t.availMe, 'a@example.org', 'b@example.org'].join(', ')} ${t.availAndMore(1)}`,
    );
    expect(search).toHaveBeenCalledTimes(calls);
    expect(create).not.toHaveBeenCalled();
});

it('shows a hidden account meeting from a notification and closes it after account removal', async () => {
    // Arrange
    const { api, snap } = await demo();
    const event = { ...snap.events[0], accountId: 'work' };
    const account = {
        id: 'work',
        label: 'Work',
        color: '#123456',
        visible: false,
        phase: 'ok' as const,
    };
    const data = { ...snap, events: [event], accounts: [account] };
    const subscribe = vi.spyOn(api, 'onOpenEvent');
    vi.spyOn(api, 'openCalendar').mockRejectedValue(new Error('Cannot expand'));
    await render(h(Popup, { snap: data }));

    // Act
    await act(async () => subscribe.mock.lastCall![0](event.id));
    const title = element('h2').textContent;
    await act(async () => element(`.detail-head [aria-label="${t.calendarExpand}"]`).click());
    const error = element('.toast').textContent;
    await render(h(Popup, { snap: { ...data, events: [] } }));

    // Assert
    expect(title).toContain(event.title);
    expect(error).toContain('Cannot expand');
    expect(document.querySelector('.detail')).toBeNull();
});

it('retains the open card if a single calendar temporarily omits its event', async () => {
    // Arrange
    const { api, snap } = await demo();
    const event = snap.events[0];
    const subscribe = vi.spyOn(api, 'onOpenEvent');
    await render(h(Popup, { snap }));
    await act(async () => subscribe.mock.lastCall![0](event.id));

    // Act
    await render(h(Popup, { snap: { ...snap, accounts: undefined, events: [] } }));

    // Assert
    expect(element('h2').textContent).toContain(event.title);
});

it('marks a clipped edit and prevents sending more than the recipient limit', async () => {
    // Arrange
    const { api, snap } = await demo();
    const people = Array.from({ length: MAX_MEETING_ATTENDEES }, (_, i) => `guest${i}@example.org`);
    vi.spyOn(api, 'getCreatePrefill').mockResolvedValue({
        title: 'Budget',
        editId: 'review',
        bodyTruncated: true,
        attendees: people,
    });
    const save = vi.spyOn(api, 'editMeeting');
    await render(h(Create, { snap }));

    // Act
    await typeText(element<HTMLInputElement>('[role=combobox]'), 'another@example.org');
    await click(t.editSend);

    // Assert
    expect(element('#cm-body').getAttribute('aria-describedby')).toBe('cm-body-limit');
    expect(document.body.textContent).toContain(t.peopleTooMany(MAX_MEETING_ATTENDEES));
    expect(save).not.toHaveBeenCalled();
});

it('allows viewing preferences without shortcut diagnostics', async () => {
    // Arrange
    const { snap } = await demo();
    delete snap.hotkeyProblems;

    // Act
    await render(h(Settings, { snap }));

    // Assert
    expect(element('#notification-profile')).toBeDefined();
});

it('does not share demo templates between accounts', async () => {
    // Arrange
    const { api, snap } = await demo();
    const before = await api.getMeetingTemplates(snap.participantGroups.account);
    const account = { ...snap.settings.account, serverUrl: 'other.example.org' };

    // Act
    await api.saveSettings({ settings: { ...snap.settings, account } });
    const after = await api.getMeetingTemplates(participantGroupAccount(account));

    // Assert
    expect(before.length).toBeGreaterThan(0);
    expect(after).toEqual([]);
});

it.each(['created', 'updated'] as const)(
    'reports invitations after a meeting is %s',
    async (status) => {
        // Arrange
        const { api, snap } = await demo();
        const edit = status === 'updated';
        vi.spyOn(api, 'getCreatePrefill').mockResolvedValue({
            title: 'Budget',
            editId: edit ? 'review' : undefined,
            attendees: ['guest@example.org'],
        });
        vi.spyOn(api, 'createMeeting').mockResolvedValue({ status: 'created', invited: 1 });
        vi.spyOn(api, 'editMeeting').mockResolvedValue({ status: 'updated', invited: 1 });
        await render(h(Create, { snap }));

        // Act
        await click(edit ? t.editSend : t.sendInvitations);
        await click('Continue to confirmation');

        // Assert
        expect(element('.create-done h1').textContent).toBe(edit ? t.editDone : t.createdTitle);
        expect(element('.create-done p').textContent).toBe(
            edit ? t.editDoneInvited(1) : t.createdInvited(1),
        );
    },
);
