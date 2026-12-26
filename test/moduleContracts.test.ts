import { expect, expectTypeOf, it } from 'vitest';

import {
    type AvailabilityTimeZone,
    availabilityTimeZone,
    type TimeZoneTime,
} from '../src/main/owa/availability';
import {
    type CreateOutcome,
    parseCreateItemResponse,
    parseResolveNames,
    type ResolveResult,
} from '../src/main/owa/ews-meeting';
import { fallbackLoginForm, mapResponseType } from '../src/main/owa/parse';
import {
    FINGERPRINT_RE,
    MAX_MEETING_LOCATION,
    MAX_MEETING_TITLE,
    RECURRENCE_KINDS,
} from '../src/shared/validate';

it('keeps the original OWA result types available to callers', () => {
    // Arrange
    const date = new Date('2027-01-11T00:00:00Z');

    // Act
    const zone = availabilityTimeZone(date, () => 0);

    // Assert
    expectTypeOf(zone).toEqualTypeOf<AvailabilityTimeZone>();
    expectTypeOf(zone.standard).toEqualTypeOf<TimeZoneTime>();
    expectTypeOf(parseResolveNames).returns.toEqualTypeOf<ResolveResult>();
    expectTypeOf(parseCreateItemResponse).returns.toEqualTypeOf<CreateOutcome>();
});

it('exposes login defaults and response mapping from the OWA parser', () => {
    // Arrange
    const base = 'https://mail.example.org';

    // Act
    const form = fallbackLoginForm(base);
    const response = mapResponseType('Decline', false);

    // Assert
    expect(form.action).toBe(`${base}/owa/auth.owa`);
    expect(response).toBe('declined');
});

it('keeps validation constants available from the shared entry point', () => {
    // Arrange
    const pin = `sha256/${'A'.repeat(43)}=`;

    // Act
    const matches = FINGERPRINT_RE.test(pin);

    // Assert
    expect(matches).toBe(true);
    expect(MAX_MEETING_TITLE).toBe(500);
    expect(MAX_MEETING_LOCATION).toBe(500);
    expect(RECURRENCE_KINDS).toContain('biweekly');
});
