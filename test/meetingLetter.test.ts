import { expect, it } from 'vitest';

import { parseMailTarget } from '../src/shared/mail-target';
import { meetingLetter } from '../src/shared/meeting-letter';
import { type AttendeeKind, type CalendarEvent } from '../src/shared/types';

const person = (email: string | undefined, kind: AttendeeKind = 'required') => ({
    name: email ?? 'Room',
    email,
    kind,
    response: 'accepted' as const,
});
const event = {
    title: 'Design review',
    organizerEmail: 'boss@x.com',
    isOrganizer: false,
    responseType: 'accepted',
} as CalendarEvent;
const details = {
    self: 'me@x.com',
    attendees: [
        person('a@x.com'),
        person('ME@x.com'),
        person('b@x.com', 'optional'),
        person('a@x.com', 'optional'),
        person(undefined),
    ],
};

it('addresses the organizer and required guests, with optional ones in copy', () =>
    expect(meetingLetter(event, details)).toEqual({
        to: ['boss@x.com', 'a@x.com'],
        cc: ['b@x.com'],
        subject: 'Design review',
        left: 1,
    }));

it('leaves the user out of their own meeting even when Exchange hides the address', () =>
    expect(
        meetingLetter({ ...event, isOrganizer: true }, { attendees: [person('a@x.com')] })?.to,
    ).toEqual(['a@x.com']));

it('has no letter for a meeting with nobody to write to', () =>
    expect(
        meetingLetter({ ...event, isOrganizer: true }, { attendees: [person(undefined)] }),
    ).toBeUndefined());

it('takes a letter to write only with addresses it can send to', () => {
    const compose = { to: ['a@x.com'], cc: [], subject: '' };

    expect(parseMailTarget({ accountId: 'acc', compose })).toMatchObject({ compose });
    expect(() => parseMailTarget({ compose: { ...compose, to: ['nobody'] } })).toThrow();
    expect(() => parseMailTarget({ compose: { ...compose, subject: 'a\nb' } })).toThrow();
});
