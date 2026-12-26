import { describe, expect, it } from 'vitest';

import { OwaError } from '../src/main/owa/errors';
import {
    createFailureText,
    deliveryUncertain,
    isTimeZoneCode,
    parseCreateItemResponse,
} from '../src/main/owa/ews-meeting';

describe('CreateItem answer', () => {
    const wrap = (body: string) =>
        `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${body}</s:Body></s:Envelope>`;
    const success = wrap(
        '<m:CreateItemResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types"><m:ResponseMessages><m:CreateItemResponseMessage ResponseClass="Success"><m:ResponseCode>NoError</m:ResponseCode><m:Items><t:CalendarItem><t:ItemId Id="AAMkA" ChangeKey="DwAAA"/></t:CalendarItem></m:Items></m:CreateItemResponseMessage></m:ResponseMessages></m:CreateItemResponse>',
    );
    const failure = (code: string, cls = 'Error') =>
        wrap(
            `<m:CreateItemResponse xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"><m:ResponseMessages><m:CreateItemResponseMessage ResponseClass="${cls}"><m:MessageText>Long text with details</m:MessageText><m:ResponseCode>${code}</m:ResponseCode><m:DescriptiveLinkKey>0</m:DescriptiveLinkKey></m:CreateItemResponseMessage></m:ResponseMessages></m:CreateItemResponse>`,
        );

    it('is a success only for ResponseClass Success', () => {
        expect(parseCreateItemResponse(success)).toEqual({ ok: true });
        // other prefixes, and a default namespace
        expect(parseCreateItemResponse(success.replaceAll('m:', 'ns1:'))).toEqual({ ok: true });
        expect(
            parseCreateItemResponse(success.replaceAll('m:', '').replace('xmlns:', 'xmlns=')),
        ).toEqual({ ok: true });
        expect(
            parseCreateItemResponse(
                success.replace('ResponseClass="Success"', "ResponseClass='Success'"),
            ),
        ).toEqual({ ok: true });
    });

    it('reads the error code of a refusal', () => {
        expect(parseCreateItemResponse(failure('ErrorAccessDenied'))).toEqual({
            ok: false,
            code: 'ErrorAccessDenied',
            kind: 'rejected',
        });
        expect(parseCreateItemResponse(failure('ErrorInvalidRecipients'))).toMatchObject({
            ok: false,
            code: 'ErrorInvalidRecipients',
        });
        // Success with a failing code, or a failing class with NoError, is not a success
        expect(parseCreateItemResponse(failure('ErrorServerBusy', 'Success'))).toMatchObject({
            ok: false,
            code: 'ErrorServerBusy',
        });
        expect(parseCreateItemResponse(failure('NoError', 'Error'))).toMatchObject({
            ok: false,
            kind: 'rejected',
        });
        expect(parseCreateItemResponse(failure('NoError', 'Warning'))).toMatchObject({
            ok: false,
            kind: 'unexpected',
        });
    });

    it('reads a SOAP fault', () => {
        const fault = wrap(
            '<s:Fault><faultcode xmlns:a="http://schemas.microsoft.com/exchange/services/2006/types">a:ErrorInvalidServerVersion</faultcode><faultstring xml:lang="en-US">The specified server version is invalid.</faultstring><detail><e:ResponseCode xmlns:e="http://schemas.microsoft.com/exchange/services/2006/errors">ErrorInvalidServerVersion</e:ResponseCode></detail></s:Fault>',
        );
        expect(parseCreateItemResponse(fault)).toEqual({
            ok: false,
            code: 'ErrorInvalidServerVersion',
            kind: 'rejected',
        });
        expect(
            parseCreateItemResponse(wrap('<s:Fault><faultcode>s:Client</faultcode></s:Fault>')),
        ).toEqual({ ok: false, kind: 'rejected' });
    });

    it('is never a success for garbage', () => {
        const garbage = [
            '',
            ' ',
            'OK',
            '{"ok":true}',
            '<html><body><form action="/owa/auth.owa"><input name="password"></form></body></html>',
            '<<<<<',
            '<m:ResponseMessages></m:ResponseMessages>',
            wrap(''),
            '<?xml version="1.0"?>',
            '<![CDATA[ResponseClass="Success"',
            '<!-- <m:CreateItemResponseMessage ResponseClass="Success"> -->',
            '\0\u0001',
            'ResponseClass="Success"',
        ];
        for (const g of garbage) expect(parseCreateItemResponse(g).ok, g.slice(0, 40)).toBe(false);
        expect(parseCreateItemResponse('<html></html>')).toEqual({ ok: false, kind: 'unexpected' });
        // a success hidden in text or a comment is not an element
        expect(
            parseCreateItemResponse(
                wrap('<p>&lt;m:CreateItemResponseMessage ResponseClass="Success"&gt;</p>'),
            ).ok,
        ).toBe(false);
    });

    it('does not repeat what the server wrote', () => {
        // a ResponseCode that is not a plain identifier is ignored: never shown, never logged
        for (const code of [
            'Error Access Denied',
            'Error&lt;script&gt;alert(1)&lt;/script&gt;',
            'E'.repeat(500),
            'Ошибка',
            '../../x',
        ]) {
            const out = parseCreateItemResponse(failure(code));
            expect(out).toMatchObject({ ok: false });
            expect((out as { code?: string }).code).toBeUndefined();
        }
        const text = createFailureText({ ok: false, kind: 'rejected' });
        expect(text).not.toContain('Long text');
        expect(createFailureText({ ok: false, code: 'ErrorSomethingNew', kind: 'rejected' })).toBe(
            'Exchange не создал встречу (ErrorSomethingNew)',
        );
        expect(
            createFailureText({ ok: false, code: 'ErrorAccessDenied', kind: 'rejected' }),
        ).toMatch(/прав/);
        expect(createFailureText({ ok: false, kind: 'unexpected' })).toMatch(/Проверьте календарь/);
    });

    it('knows a time zone refusal and an uncertain delivery', () => {
        expect(isTimeZoneCode('ErrorTimeZone')).toBe(true);
        expect(isTimeZoneCode('ErrorInvalidTimeZone')).toBe(true);
        expect(isTimeZoneCode('ErrorAccessDenied')).toBe(false);

        expect(isTimeZoneCode(undefined)).toBe(false);
        // not reached the server: certain; a timeout or a cut connection: uncertain
        expect(
            deliveryUncertain(
                new OwaError('network', 'x', undefined, 'net::ERR_NAME_NOT_RESOLVED'),
            ),
        ).toBe(false);
        expect(
            deliveryUncertain(
                new OwaError('network', 'x', undefined, 'net::ERR_CONNECTION_REFUSED'),
            ),
        ).toBe(false);
        expect(deliveryUncertain(new OwaError('network', 'Сервер не ответил вовремя'))).toBe(true);
        expect(deliveryUncertain(new OwaError('network', 'Соединение прервано'))).toBe(true);
        expect(
            deliveryUncertain(new OwaError('network', 'x', undefined, 'net::ERR_CONNECTION_RESET')),
        ).toBe(true);
        expect(deliveryUncertain(new OwaError('auth', 'x'))).toBe(false);
        expect(deliveryUncertain(new Error('x'))).toBe(false);
    });
});
