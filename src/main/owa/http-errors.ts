import { type CertInfo } from '../../shared/types';

import { OwaError } from './errors';

export function networkMessage(chromiumError: string): string {
    if (/ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED/.test(chromiumError))
        return 'Сервер не найден — проверьте адрес или VPN';
    if (/ERR_INTERNET_DISCONNECTED/.test(chromiumError)) return 'Нет подключения к интернету';
    if (
        /ERR_CONNECTION_(REFUSED|TIMED_OUT|RESET|CLOSED|ABORTED)|ERR_ADDRESS_UNREACHABLE|ERR_TIMED_OUT|ERR_SOCKET_NOT_CONNECTED/.test(
            chromiumError,
        )
    )
        return 'Сервер недоступен — возможно, выключен VPN';
    if (/ERR_PROXY|ERR_TUNNEL_CONNECTION_FAILED|ERR_UNEXPECTED_PROXY_AUTH/.test(chromiumError))
        return 'Ошибка прокси-сервера';
    if (/ERR_(HTTP2|SPDY|QUIC)_/.test(chromiumError))
        return 'Сервер оборвал соединение (ошибка протокола) — возможно, запрос не пропускает шлюз или прокси';
    if (
        /ERR_EMPTY_RESPONSE|ERR_RESPONSE_HEADERS_TRUNCATED|ERR_INCOMPLETE_CHUNKED_ENCODING|ERR_CONTENT_LENGTH_MISMATCH/.test(
            chromiumError,
        )
    )
        return 'Сервер закрыл соединение, не ответив — возможно, запрос заблокирован';
    if (/ERR_BLOCKED_BY_(CLIENT|ADMINISTRATOR|RESPONSE)|ERR_ACCESS_DENIED/.test(chromiumError))
        return 'Запрос заблокирован на этом компьютере или в сети';
    // An unknown reason: the Chromium code itself is the only useful thing to show, and it is not
    // text from the server — it is a fixed identifier, so it can be put in front of the person.
    const code = /\bERR_[A-Z0-9_]{3,60}\b/.exec(chromiumError)?.[0];
    return code ? `Нет связи с сервером Exchange (${code})` : 'Нет связи с сервером Exchange';
}

export function certificateError(cert?: CertInfo) {
    const message = cert
        ? `Сертификат сервера ${cert.host} ${cert.reason}. Выдан «${cert.issuer}» для «${cert.subject}»`
        : 'Защищённое соединение с сервером не удалось установить';
    const error = new OwaError('certificate', message, undefined, cert?.fingerprint);
    error.cert = cert;
    return error;
}
