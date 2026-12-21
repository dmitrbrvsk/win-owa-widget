import { OwaError } from './errors';
import { xmlAttr, xmlTokens } from './xml';

export type CreateOutcome =
    | { ok: true }
    | {
          ok: false;
          /** EWS ResponseCode, only when it is a plain identifier. */
          code?: string;
          /** `rejected`: Exchange said no. `unexpected`: the answer was not an EWS answer. */
          kind: 'rejected' | 'unexpected';
      };

/** A ResponseCode is an identifier such as `ErrorAccessDenied`; anything else from the server is not repeated anywhere. */
const CODE = /^[A-Za-z][A-Za-z0-9]{2,80}$/;

interface EwsHead {
    responseClass?: string;
    code?: string;
    fault: boolean;
}

/** The first `…ResponseMessage` element's ResponseClass and the first ResponseCode, with any namespace prefix. */
export function ewsHead(xml: string): EwsHead {
    const head: EwsHead = { fault: false };
    let wantCode = false;
    for (const tok of xmlTokens(xml)) {
        if (tok.t === 'open') {
            if (tok.name === 'Fault') head.fault = true;
            else if (head.responseClass === undefined && tok.name.endsWith('ResponseMessage'))
                head.responseClass = xmlAttr(tok.attrs, 'ResponseClass');
            else if (tok.name === 'ResponseCode' && head.code === undefined) wantCode = true;
        } else if (tok.t === 'text' && wantCode) {
            const code = tok.text.trim();
            head.code = CODE.test(code) ? code : undefined;
            wantCode = false;
            if (head.code !== undefined && head.responseClass !== undefined) break;
        } else if (tok.t === 'close' && tok.name === 'ResponseCode') wantCode = false;
    }
    return head;
}

/**
 * Reads the CreateItem answer. Success needs an explicit `ResponseClass="Success"` (and `NoError`):
 * an HTML page, an empty body or a half answer never count as "meeting created".
 */
export function parseCreateItemResponse(xml: string): CreateOutcome {
    const h = ewsHead(xml);
    if (h.responseClass === 'Success' && (h.code === undefined || h.code === 'NoError'))
        return { ok: true };
    if (h.code && h.code !== 'NoError') return { ok: false, code: h.code, kind: 'rejected' };
    return { ok: false, kind: h.fault || h.responseClass === 'Error' ? 'rejected' : 'unexpected' };
}

/** A time zone Exchange does not know: the request is repeated once without the zone (the instants stay right, the meeting is then in UTC). */
export function isTimeZoneCode(code: string | undefined): boolean {
    return !!code && /TimeZone/i.test(code);
}

export const FAILURES: Record<string, string> = {
    ErrorAccessDenied: 'Нет прав на создание встреч в этом календаре',
    ErrorInvalidRecipients: 'Exchange не принял адреса получателей. Проверьте их',
    ErrorInvalidSmtpAddress: 'Exchange не принял один из адресов получателей. Проверьте их',
    ErrorQuotaExceeded: 'Превышена квота почтового ящика',
    ErrorMessageSizeExceeded: 'Описание встречи слишком большое для Exchange',
    ErrorCalendarEndDateIsEarlierThanStartDate:
        'Exchange: встреча заканчивается раньше, чем начинается',
    ErrorCalendarDurationIsTooLong: 'Встреча слишком длинная для Exchange',
    ErrorCalendarOutOfRange: 'Дата встречи вне диапазона, который принимает Exchange',
    ErrorInvalidServerVersion: 'Эта версия Exchange не поддерживает создание встреч таким способом',
    ErrorNonExistentMailbox: 'Почтовый ящик не найден',
    ErrorServerBusy: 'Сервер Exchange занят — повторите позже',
    ErrorTimeoutExpired:
        'Сервер Exchange не успел ответить — проверьте календарь и повторите позже',
    ErrorMailboxStoreUnavailable: 'Почтовый ящик сейчас недоступен — повторите позже',
    ErrorInternalServerTransientError: 'Временная ошибка сервера Exchange — повторите позже',
    ErrorADUnavailable: 'Каталог Exchange недоступен — повторите позже',
    ErrorConnectionFailed:
        'Сервер Exchange не смог соединиться с почтовым ящиком — повторите позже',
};

/** A message for the person, built only from what we know: never the server's own text. */
export function createFailureText(o: Extract<CreateOutcome, { ok: false }>): string {
    if (o.code && FAILURES[o.code]) return FAILURES[o.code];
    if (o.code) return `Exchange не создал встречу (${o.code})`;
    if (o.kind === 'unexpected')
        return 'Сервер вернул неожиданный ответ. Проверьте календарь, прежде чем отправлять ещё раз';
    return 'Exchange не создал встречу';
}

/** Chromium errors that can only happen before a request left the machine: nothing was created. */
const NOT_SENT =
    /ERR_(?:NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|INTERNET_DISCONNECTED|CONNECTION_REFUSED|CONNECTION_TIMED_OUT|ADDRESS_UNREACHABLE|PROXY_CONNECTION_FAILED)/;

/**
 * A network failure after which the meeting may still exist (a timeout, a connection cut while the
 * answer was on its way). The person is told to look at the calendar before sending again.
 */
export function deliveryUncertain(e: unknown): boolean {
    return e instanceof OwaError && e.kind === 'network' && (!e.detail || !NOT_SENT.test(e.detail));
}
