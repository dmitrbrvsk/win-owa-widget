import { describe, expect, it } from 'vitest';

import { after, before } from './editMeetingFixtures';
import {
    client,
    ewsAnswer,
    ewsCalls,
    MEETING,
    OwaError,
    parseRsvpResponse,
    rsvpFailureText,
    srv,
} from './ewsFixtures';

describe('createMeeting: a time zone Exchange refuses', () => {
    it('repeats the request without the zone when the meeting mails nobody', async () => {
        const answers = [ewsAnswer('Error', 'ErrorTimeZone'), ewsAnswer('Success', 'NoError')];
        srv.reply = (c) => ({
            status: 200,
            body: c.url.includes('/EWS/') ? (answers.shift() ?? '') : '',
        });

        await client().createMeeting({ ...MEETING });

        const ews = ewsCalls();
        expect(ews).toHaveLength(2);
        expect(ews[0].body).toContain('SendMeetingInvitations="SendToNone"');
        expect(ews[0].body).toContain('TimeZoneContext');
        expect(ews[1].body).not.toContain('TimeZoneContext');
    });

    it('never repeats the request when the meeting has attendees: the invitations may be out', async () => {
        srv.reply = (c) => ({
            status: 200,
            body: c.url.includes('/EWS/') ? ewsAnswer('Error', 'ErrorTimeZone') : '',
        });

        const e = await client()
            .createMeeting({ ...MEETING, requiredAttendees: ['a@example.com'] })
            .then(
                () => {},
                (err: unknown) => err,
            );

        expect(e).toBeInstanceOf(OwaError);
        expect((e as InstanceType<typeof OwaError>).kind).toBe('server');
        expect((e as Error).message).toMatch(/часовой пояс/);
        expect((e as Error).message).toMatch(/проверьте календарь/i);
        expect(ewsCalls()).toHaveLength(1);
    });

    it('does not repeat for an optional attendee either, whatever the code looks like', async () => {
        srv.reply = (c) => ({
            status: 200,
            body: c.url.includes('/EWS/') ? ewsAnswer('Error', 'ErrorInvalidTimeZoneValue') : '',
        });

        await expect(
            client().createMeeting({ ...MEETING, optionalAttendees: ['b@example.com'] }),
        ).rejects.toThrow(/часовой пояс/);
        expect(ewsCalls()).toHaveLength(1);
    });
});

describe('parseRsvpResponse', () => {
    it('needs an explicit success, whatever prefix the server uses', () => {
        expect(parseRsvpResponse(ewsAnswer('Success', 'NoError'))).toEqual({ ok: true });
        expect(parseRsvpResponse(ewsAnswer('Success', 'NoError', 'messages'))).toEqual({
            ok: true,
        });
        expect(parseRsvpResponse(ewsAnswer('Success', undefined, ''))).toEqual({ ok: true });
    });

    it('reads an error answer written with another prefix or none', () => {
        expect(parseRsvpResponse(ewsAnswer('Error', 'ErrorAccessDenied', 'messages'))).toEqual({
            ok: false,
            code: 'ErrorAccessDenied',
        });
        expect(parseRsvpResponse(ewsAnswer('Error', 'ErrorAccessDenied', ''))).toEqual({
            ok: false,
            code: 'ErrorAccessDenied',
        });
        expect(parseRsvpResponse(ewsAnswer('Warning', 'ErrorStaleObject'))).toEqual({
            ok: false,
            code: 'ErrorStaleObject',
        });
    });

    it('refuses a success class that carries an error code, and an answer with no class at all', () => {
        expect(parseRsvpResponse(ewsAnswer('Success', 'ErrorAccessDenied'))).toEqual({
            ok: false,
            code: 'ErrorAccessDenied',
        });
        expect(parseRsvpResponse('<m:ResponseCode>NoError</m:ResponseCode>')).toEqual({
            ok: false,
            code: 'NoError',
        });
    });

    it('refuses anything that is not an EWS answer', () => {
        expect(parseRsvpResponse('<html><body><h1>403 Forbidden</h1></body></html>')).toEqual({
            ok: false,
            code: undefined,
        });
        expect(parseRsvpResponse('')).toEqual({ ok: false, code: undefined });
        expect(
            parseRsvpResponse(
                '<s:Envelope><s:Body><s:Fault><faultstring>oops</faultstring></s:Fault></s:Body></s:Envelope>',
            ),
        ).toEqual({ ok: false, code: undefined });
        // A code that is not a plain identifier is the server's text, never shown and never a success.
        expect(parseRsvpResponse(ewsAnswer('Success', 'не удалось'))).toEqual({
            ok: false,
            code: undefined,
        });
    });

    it('names the code when there is one and warns about the calendar when there is not', () => {
        expect(rsvpFailureText('ErrorAccessDenied')).toBe('Exchange: ErrorAccessDenied');

        expect(rsvpFailureText(undefined)).toMatch(/календар/i);
    });
});

describe('respond', () => {
    it('reports an error answer written with another namespace prefix', async () => {
        srv.reply = (c) => ({
            status: 200,
            body: c.url.includes('/EWS/')
                ? ewsAnswer('Error', 'ErrorAccessDenied', 'messages')
                : '',
        });
        await expect(client().respond('AAMk1', undefined, 'accept')).rejects.toThrow(
            'Exchange: ErrorAccessDenied',
        );
    });

    it('reports an HTML error page instead of calling the invitation answered', async () => {
        srv.reply = (c) => ({
            status: 200,
            body: c.url.includes('/EWS/')
                ? '<html><body>Access blocked by policy</body></html>'
                : '',
        });
        await expect(client().respond('AAMk1', undefined, 'decline')).rejects.toThrow(
            /не подтвердил ответ/,
        );
    });

    it('accepts an answer whose success is explicit, with any prefix', async () => {
        srv.reply = (c) => ({
            status: 200,
            body: c.url.includes('/EWS/') ? ewsAnswer('Success', 'NoError', 'messages') : '',
        });
        await expect(client().respond('AAMk1', 'CK1', 'tentative')).resolves.toBeUndefined();
        expect(ewsCalls()).toHaveLength(1);
    });

    it('still repeats a stale change key once, without the change key', async () => {
        const answers = [ewsAnswer('Error', 'ErrorStaleObject'), ewsAnswer('Success', 'NoError')];
        srv.reply = (c) => ({
            status: 200,
            body: c.url.includes('/EWS/') ? (answers.shift() ?? '') : '',
        });

        await client().respond('AAMk1', 'CK1', 'accept');

        const ews = ewsCalls();
        expect(ews).toHaveLength(2);
        expect(ews[0].body).toContain('ChangeKey="CK1"');
        expect(ews[1].body).not.toContain('ChangeKey');
    });
});

describe('changes with an ambiguous Exchange response', () => {
    it.each(['update', 'cancel'] as const)(
        'does not retry %s after an unrecognized response',
        async (operation) => {
            srv.reply = () => ({ status: 200, body: '<unexpected/>' });
            const owa = client();
            const change =
                operation === 'update'
                    ? owa.updateMeeting(before(), after({ title: 'Changed' }), ['title'])
                    : owa.cancelMeeting(before().id, before().changeKey);
            await expect(change).rejects.toBeInstanceOf(OwaError);
            const requests = ewsCalls();
            expect(requests).toHaveLength(1);
            expect(requests[0].body).toContain(
                operation === 'update' ? 'UpdateItem' : 'CancelCalendarItem',
            );
        },
    );
});
