import { expect, it } from 'vitest';

import { findTimeRequest } from '../src/shared/find-time';
import { MAX_MEETING_TITLE } from '../src/shared/validate-meetings';

const at = (address: string) => ({ name: '', address });
const people = (count: number) => Array.from({ length: count }, (_, i) => at(`p${i}@x.com`));
const mail = {
    subject: 'Re: FW: Бюджет',
    from: at('a@x.com'),
    to: [at('me@x.com'), at('b@x.com')],
    cc: [at('c@x.com'), at('a@x.com')],
};

it('splits the people of a letter into required and optional', () =>
    expect(findTimeRequest(mail, 'Me@x.com')).toEqual({
        title: 'Бюджет',
        required: ['a@x.com', 'b@x.com'],
        optional: ['c@x.com'],
        left: 0,
        hidden: false,
    }));

it('leaves the user out of their own letter', () =>
    expect(findTimeRequest({ ...mail, from: at('me@x.com') }, 'me@x.com').required).toEqual([
        'b@x.com',
    ]));

it('keeps 20 people, the required ones first', () => {
    const request = findTimeRequest({ ...mail, to: people(25) }, 'me@x.com');
    expect([request.required.length, request.optional.length, request.left]).toEqual([20, 0, 7]);
});

it('counts people who have no address it can invite', () =>
    expect(
        findTimeRequest({ ...mail, to: [{ name: 'Room', address: '/o=org/cn=room' }], cc: [] }),
    ).toMatchObject({ required: ['a@x.com'], left: 1 }));

it('tells when the letter does not list everyone', () =>
    expect(findTimeRequest({ ...mail, recipientsIncomplete: true }).hidden).toBe(true));

it('keeps the subject within a meeting title', () =>
    expect(findTimeRequest({ ...mail, subject: `Fwd: ${'x'.repeat(600)}` }).title).toHaveLength(
        MAX_MEETING_TITLE,
    ));
