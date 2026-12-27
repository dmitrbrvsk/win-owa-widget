// @vitest-environment jsdom
import { act, createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { Mail } from '../src/renderer/mail';
import { mailMock } from '../src/renderer/mail-mock';
import { SLOT_MINUTES } from '../src/shared/availability';
import { MAIL_BODY_LIMIT, type MailApi } from '../src/shared/mail';
import { type AvailabilityRequest, type AvailabilityResult } from '../src/shared/types';

import { click, noDirectory, render, snapshot, typeText } from './uiWidget';

type Api = Record<keyof MailApi | 'getAvailability', ReturnType<typeof vi.fn>>;
const api = vi.hoisted(() => ({}) as Api);
vi.mock('../src/renderer/api', () => ({ api, isBrowserDemo: false }));

/** The answer for the asked window: every half hour of it in one state. */
function busyTime({ start, end }: AvailabilityRequest, digit: string): AvailabilityResult {
    const slots = (Date.parse(end) - Date.parse(start)) / (SLOT_MINUTES * 60_000);
    return {
        start,
        end,
        slotMinutes: SLOT_MINUTES,
        self: { email: 'me', digits: digit.repeat(slots) },
        people: [],
    };
}

async function compose(answer: (request: AvailabilityRequest) => Promise<AvailabilityResult>) {
    vi.setSystemTime(new Date('2026-12-28T10:00'));
    const snap = snapshot();
    snap.settings.mailEnabled = true;
    Object.assign(
        api,
        noDirectory,
        mailMock(() => snap),
        { getAvailability: vi.fn(answer) },
    );
    await render(createElement(Mail, { snap }));
    await click('New email');
}

const letter = () => document.querySelector('textarea')!;
const alertText = () => document.querySelector('.mail-compose [role=alert]')?.textContent;

it('inserts the free intervals of five working days at the cursor', async () => {
    await compose(async (request) => busyTime(request, '0'));
    await typeText(letter(), 'Hello\nBye');
    letter().setSelectionRange(5, 5);
    await click('Insert free time');

    const lines = letter().value.split('\n');
    expect(lines[0]).toBe('Hello');
    expect(lines[1]).toContain('I am available (');
    expect(lines).toHaveLength(8); // greeting, heading, five days, signature
    expect(lines.at(-1)).toBe('Bye');
    // Typing goes on where the person was, not after the signature.
    expect(letter().selectionStart).toBe(letter().value.indexOf('Bye'));
    expect(document.activeElement).toBe(letter());
    expect(api.getAvailability).toHaveBeenCalledWith(
        expect.objectContaining({ emails: [] }),
        'work',
    );
});

it('keeps what was typed while the answer was coming', async () => {
    let answer = () => {};
    await compose(
        (request) =>
            new Promise((resolve) => {
                answer = () => resolve(busyTime(request, '0'));
            }),
    );
    await click('Insert free time');
    await typeText(letter(), 'Typed meanwhile');
    await act(async () => answer());

    expect(letter().value).toContain('Typed meanwhile');
    expect(letter().value).toContain('I am available (');
});

it.each([
    ['all busy', '2', 'No free time found'],
    ['unknown', '4', 'Could not read your calendar'],
])('leaves the letter alone when the time is %s', async (_name, digit, message) => {
    await compose(async (request) => busyTime(request, digit));
    await typeText(letter(), 'Hello');
    await click('Insert free time');

    expect(letter().value).toBe('Hello');
    expect(alertText()).toBe(message);
});

it('leaves the letter alone when the server has no answer for the mailbox', async () => {
    await compose(async (request) => ({ ...busyTime(request, '0'), self: undefined }));
    await click('Insert free time');

    expect(letter().value).toBe('');
    expect(alertText()).toBe('Could not read your calendar');
});

it('leaves a full letter alone and says it is too long', async () => {
    await compose(async (request) => busyTime(request, '0'));
    const full = 'a'.repeat(MAIL_BODY_LIMIT);
    await typeText(letter(), full);

    await click('Insert free time');

    expect(letter().value).toBe(full);
    expect(alertText()).toBe('The letter is too long.');
});
