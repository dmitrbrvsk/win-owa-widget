import { expect, it } from 'vitest';

import {
    defaultCalendarFolder,
    htmlToText,
    looksLikeOwaLogon,
    mapCalendarItem,
    mapResponseType,
    owaLoginForm,
    parseEventDetails,
    parseLoginForm,
    parseOwaDate,
} from '../src/main/owa/parse';

const base = 'https://mail.example.org';
const page = `${base}/owa/`;
it('uses the first explicit form action and tolerates hidden fields without a value', () => {
    // Arrange
    const html =
        "<form></form><form action='/auth.owa'><input type='hidden' name='empty'><input type='hidden'></form><form action='/other'>";

    // Act
    const result = parseLoginForm(html, page, base);

    // Assert
    expect(result.action).toBe(`${base}/auth.owa`);
    expect(result.hiddenFields).toEqual([['empty', '']]);
});

it.each(['<input><input name="passwd">', '<form action="https://["><input type="password">'])(
    'rejects a missing or malformed form destination %s',
    (html) => {
        // Arrange
        const markup = `${html}</form>`;

        // Act
        const result = owaLoginForm(markup, page, base);

        // Assert
        expect(result).toBeNull();
    },
);

it.each(['AUTH_LOGON', 'LOGON.ASPX'])(
    'recognizes the sign-in marker %s in the response',
    (marker) => {
        // Arrange
        const html = `<body>${marker}</body>`;

        // Act
        const result = looksLikeOwaLogon('invalid', html);

        // Assert
        expect(result).toBe(true);
    },
);

it.each(['/Date(9999999999999999999)/', 'invalidZ', '2027-13-01T10:00'])(
    'rejects invalid Exchange time %s',
    (time) => {
        // Arrange
        const timezone = 'UTC';

        // Act
        const result = parseOwaDate(time, timezone);

        // Assert
        expect(result).toBeNull();
    },
);

it('defaults omitted seconds to zero in local wall time', () => {
    // Arrange
    const text = '2027-01-11T12:15';

    // Act
    const result = parseOwaDate(text);

    // Assert
    expect(result).toEqual(new Date(2027, 0, 11, 12, 15));
});

it.each([
    ['Decline', 'declined'],
    ['Organizer', 'organizer'],
])('normalizes %s even without an organizer flag', (raw, expected) => {
    // Arrange
    const organizer = false;

    // Act
    const response = mapResponseType(raw, organizer);

    // Assert
    expect(response).toBe(expected);
});

it('uses the recurring UID and a scalar category without exposing empty markup', () => {
    // Arrange
    const raw = {
        Start: '2027-01-11T09:00Z',
        End: '2027-01-11T10:00Z',
        UID: 'series',
        IsRecurring: true,
        Categories: 'Work',
        Preview: '<b></b>',
    };

    // Act
    const result = mapCalendarItem(raw);
    const empty = mapCalendarItem(null);

    // Assert
    expect(empty).toBeNull();
    expect(result).toMatchObject({
        title: '',
        bodyPreview: undefined,
        categories: ['Work'],
        seriesId: 'series',
    });
});

it.each([
    { DistinguishedFolderId: 'calendar' },
    { DisplayName: ' CALENDAR ' },
    { IsDefaultFolder: true },
])('prefers a recognized calendar folder %j', (attributes) => {
    // Arrange
    const folders = [
        { FolderId: { Id: 'fallback' } },
        { FolderId: { Id: 'wanted' }, ...attributes },
    ];

    // Act
    const result = defaultCalendarFolder(folders);

    // Assert
    expect(result?.id).toBe('wanted');
});

it('falls back to the first folder only if there are candidates', () => {
    // Arrange
    const first = { FolderId: { Id: 'first' } };

    // Act
    const result = defaultCalendarFolder([first, { FolderId: { Id: 'last' } }]);
    const empty = defaultCalendarFolder([]);

    // Assert
    expect(result?.id).toBe('first');
    expect(empty).toBeUndefined();
});

it('ignores malformed attendees and falls back to email for display', () => {
    // Arrange
    const email = 'person@example.org';
    const raw = {
        RequiredAttendees: { Attendee: [null, {}, { Mailbox: { EmailAddress: email } }] },
        Body: { Value: '<br>', BodyType: 'HTML' },
    };

    // Act
    const result = parseEventDetails(raw);

    // Assert
    expect(result.attendees).toMatchObject([{ email, name: email, kind: 'required' }]);
    expect(result.bodyText).toBeUndefined();
});

it('bounds large attendee lists for both invitation roles', () => {
    // Arrange
    const people = Array.from({ length: 510 }, (_, i) => ({ Name: `Guest ${i}` }));

    // Act
    const result = parseEventDetails([
        { RequiredAttendees: people, OptionalAttendees: people },
        { RequiredAttendees: people },
    ]);

    // Assert
    expect(result.attendees).toHaveLength(1000);
    expect(result.attendees.at(-1)).toMatchObject({ kind: 'optional', name: 'Guest 499' });
});

it.each([
    ['<article>Text</article><a', 'Text<a'],
    ['<a href="x"', '<a href="x"'],
    ['&#0; &#x110000;', '&#0; &#x110000;'],
    [`<a ${'x'.repeat(4100)}>link</a>`, 'link'],
])('preserves readable text for malformed markup case %#', (html, expected) => {
    // Arrange
    const body = `<div>${html}`;

    // Act
    const result = htmlToText(body);

    // Assert
    expect(result).toBe(expected);
});
