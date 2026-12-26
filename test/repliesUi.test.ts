// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { AttendanceControls } from '../src/renderer/attendance-controls';
import { smartOptionReasons } from '../src/renderer/smart-availability-controls';
import { EMPTY_MEETING } from '../src/shared/meeting-extras';

import { demo, press } from './demoScreen';
import { render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));
it.each([true, false])('tracks each valid required attendee only once (%s)', async (ru) => {
    // Arrange
    await demo();
    const patch = vi.fn();
    const person = {
        name: '',
        kind: 'required',
        email: 'User@example.org',
        response: 'tentative',
    } as const;
    const people = [
        person,
        { ...person, email: 'user@example.org' },
        { ...person, email: undefined },
    ];
    const props = { people, ru, patch };
    await render(h(AttendanceControls, { ...props, data: EMPTY_MEETING }));

    // Act
    await press('input');
    await render(h(AttendanceControls, { ...props, data: { ...EMPTY_MEETING, trackReplies: [] } }));
    const options = document.querySelectorAll('input').length;
    await press('input', 1);
    await render(
        h(AttendanceControls, {
            ...props,
            data: { ...EMPTY_MEETING, trackReplies: ['user@example.org'] },
        }),
    );
    await press('input', 1);
    await press('input');
    await render(h(AttendanceControls, { ...props, people: [], data: EMPTY_MEETING }));

    // Assert
    expect(options).toBe(2);
    expect(patch.mock.calls.map(([v]) => v)).toEqual([
        { trackReplies: [] },
        { trackReplies: ['user@example.org'] },
        { trackReplies: [] },
        { trackReplies: undefined },
    ]);
    expect(document.querySelector('input')).toBeNull();
});

it.each(['en', 'ru'] as const)(
    'explains every uncertain and busy attendee and preferred hours in %s',
    (lang) => {
        // Arrange
        const option = {
            start: 0,
            end: 3_600_000,
            score: 57,
            kind: 'tentative' as const,
            tentative: ['Alice'],
            unknown: ['Bob'],
            optionalCount: 4,
            optionalFree: 1,
            optionalBusy: ['Carol'],
            optionalUnknown: ['Dan'],
            optionalTentative: ['Eve'],
            preferred: true,
            overLunch: true,
        };
        const names = (list: string[]) => list.join(',');

        // Act
        const reasons = smartOptionReasons(option, 'morning', lang, names);
        const outside = smartOptionReasons({ ...option, preferred: false }, 'morning', lang, names);

        // Assert
        expect(reasons).toHaveLength(8);
        for (const name of ['Alice', 'Bob', 'Carol', 'Dan', 'Eve'])
            expect(reasons.join(' ')).toContain(name);
        expect(reasons[6]).not.toEqual(outside[6]);
    },
);
