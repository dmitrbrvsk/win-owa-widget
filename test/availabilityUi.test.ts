// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Availability } from '../src/renderer/Availability';

import { choose, demo, element, press, tick } from './demoScreen';
import { click, key, render, t, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

const alex = 'alex@example.org';
const sam = 'sam@example.org';
async function add(email: string, optional = false) {
    const input = element<HTMLInputElement>('.av-smart-person-field input', Number(optional));
    await typeText(input, email);
    await key(input, 'Enter');
    await tick();
}
async function start() {
    const data = await demo();
    await render(h(Availability, { snap: data.snap }));
    await tick();
    return data;
}
it('loads a week at a time and includes weekends only when requested', async () => {
    // Arrange
    const { api } = await start();
    const request = vi.spyOn(api, 'getAvailability');
    const week = element('.av-week').textContent;

    // Act
    await click(t.availNextWeek);
    await tick();
    const next = element('.av-week').textContent;
    await click(t.availWeekends);
    const days = document.querySelectorAll('.av-day').length;
    await click(t.availPrevWeek);
    await tick();
    await click(t.availReload);
    await tick();

    // Assert
    expect(week).not.toBe(next);
    expect(element('.av-week').textContent).toBe(week);
    expect(days).toBe(7);
    expect(request.mock.calls.length).toBeGreaterThanOrEqual(3);
});

it('leaves room to align Friday and centers options outside the sticky name column', async () => {
    // Arrange
    const { snap } = await demo();
    vi.setSystemTime(new Date(2027, 0, 15, 9));

    // Act
    await render(h(Availability, { snap }));
    await tick();
    const pane = element('.av-scroll');
    const grid = element('.av-grid');

    // Assert
    expect(pane.scrollLeft).toBe(1344);
    expect(grid.style.minWidth).toBe('calc(100% + 1344px)');
    expect(pane.style.scrollPaddingInlineStart).toBe('190px');
});

it('prepares the selected time with separate required and optional recipients', async () => {
    // Arrange
    const { api } = await start();
    await add(alex);
    await add(sam, true);

    // Act
    await choose('.av-smart-field select', '30');
    await press('.av-opt');
    await press('.av-create button');
    const draft = await api.getCreatePrefill();

    // Assert
    expect(draft?.attendees).toEqual([alex]);
    expect(draft?.optional).toEqual([sam]);
    expect(Date.parse(draft!.end!) - Date.parse(draft!.start!)).toBe(1_800_000);
    expect(location.hash).toBe('#/create');
});

it('invalidates a selected slot after a duration change and flags an invalid range', async () => {
    // Arrange
    await start();
    await press('.av-opt');

    // Act
    await choose('.av-smart-field select', 'custom');
    const minutes = element<HTMLInputElement>('.av-smart-field input[type=number]');
    await typeText(minutes, '9');
    const invalid = minutes.ariaInvalid;
    await typeText(minutes, '75');
    await choose('.av-smart-fields select', '15');
    await choose('.av-smart-fields select', 'custom', 1);
    await typeText(element<HTMLInputElement>('.av-smart-range input'), '14:00');
    await typeText(element<HTMLInputElement>('.av-smart-range input', 1), '12:00');
    await press('.av-smart-checks input');

    // Assert
    expect(invalid).toBe('true');
    expect(minutes.ariaInvalid).toBe('false');
    expect(element('.av-smart-controls [role=alert]').textContent).toBeTruthy();
    expect(element<HTMLButtonElement>('.av-create button').disabled).toBe(true);
});

it('retries availability after a network error and reports draft errors separately', async () => {
    // Arrange
    const { api, snap } = await demo();
    vi.spyOn(api, 'getAvailability').mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(api, 'openCreateMeeting').mockRejectedValueOnce(new Error('launch failed'));
    await render(h(Availability, { snap }));

    // Act
    await tick();
    const error = document.body.textContent;
    await click(t.availReload);
    await tick();
    await press('.av-opt');
    await press('.av-create button');

    // Assert
    expect(error).toContain('offline');
    expect(document.body.textContent).not.toContain('offline');
    expect(document.body.textContent).toContain('launch failed');
});

it('saves, renames and deletes the group only after confirmation', async () => {
    // Arrange
    const { api } = await start();
    await add(alex);
    await click(t.groupSaveNew);

    // Act
    await typeText(element<HTMLInputElement>('.av-group-editor input'), 'Testers');
    await press('.av-group-editor .primary');
    const saved = await api.getSnapshot();
    await render(h(Availability, { snap: saved }));
    await choose('.av-group-select', saved.participantGroups.groups[0].id);
    await click(t.groupEdit);
    await typeText(element<HTMLInputElement>('.av-group-editor input'), 'Developers');
    await press('.av-group-editor .primary');
    await click(t.groupDelete);
    await press('.av-group-delete button', 1);
    const renamed = await api.getSnapshot();
    await click(t.groupDelete);
    await press('.av-group-delete .danger');
    const final = await api.getSnapshot();

    // Assert
    expect(saved.participantGroups.groups[0]).toMatchObject({ name: 'Testers', emails: [alex] });
    expect(renamed.participantGroups.groups[0]).toMatchObject({
        name: 'Developers',
        id: saved.participantGroups.groups[0].id,
    });
    expect(final.participantGroups.groups).toEqual([]);
});

it('uses a saved team to look for a common half hour', async () => {
    // Arrange
    const { api, snap } = await demo();
    const group = await api.saveParticipantGroup(snap.participantGroups.account, {
        name: 'Team',
        emails: [alex, sam],
    });
    await render(h(Availability, { snap: await api.getSnapshot() }));
    await tick();

    // Act
    await choose('.av-group-select', group.id);
    await tick();
    await click('My team');
    await tick();
    const members = document.querySelectorAll('label.team-member').length;
    await press('label.team-member input');
    await press('dialog .schedule-block .primary');
    await tick();

    // Assert
    expect(members).toBe(2);
    expect(document.querySelector('dialog')).toBeNull();
    expect(element<HTMLSelectElement>('.av-smart-field select').value).toBe('30');
});

it('starts, polls and stops watching for a free slot', async () => {
    // Arrange
    const { api } = await start();
    const watch = vi.spyOn(api, 'watchSlots');
    await add(alex);
    await click('Watch for a slot');

    // Act
    await typeText(element<HTMLInputElement>('.schedule-limit'), '9');
    await click('Start watching');
    await tick(5100);
    const active = element('dialog').textContent;
    await click('Stop');
    await press('dialog .icon-btn');
    const list = await api.watchSlots({ kind: 'list' });

    // Assert
    expect(active).toContain(alex);
    expect(watch.mock.calls.map(([a]) => a.kind)).toEqual(
        expect.arrayContaining(['start', 'list', 'stop']),
    );
    expect(list).toHaveLength(0);
});

it('shares only free intervals in the requested time zone', async () => {
    // Arrange
    const { api } = await start();
    const copy = vi.spyOn(api, 'copyText');
    await click('Share availability');

    // Act
    await choose('dialog select', '7');
    await choose('dialog select', '45', 1);
    await press('dialog input');
    await choose('dialog select', 'Europe/Moscow', 2);
    const text = element('.share-preview').textContent;
    await click('Copy');

    // Assert
    expect(text).not.toContain('Design review');
    expect(text).toContain('Europe/Moscow');
    expect(copy).toHaveBeenCalledExactlyOnceWith(text);
    expect(element('dialog .primary').textContent).toBe('Copied');
});

it.each(['getAvailability', 'copyText'] as const)(
    'shows a sharing error from %s',
    async (method) => {
        // Arrange
        const { api } = await start();
        vi.spyOn(api, method).mockRejectedValue(new Error('unavailable'));

        // Act
        await click('Share availability');
        if (method === 'copyText') await click('Copy');

        // Assert
        expect(element('dialog').textContent).toContain('unavailable');
    },
);
