import { log, safeUrlForLog } from '../log';

import { type HttpResponse, OwaError } from './http';
import { type OwaSession } from './owa-session';
import { formActionOf, type LoginForm, owaLoginForm } from './parse';

/** The logon page is fetched from the server and must carry OWA's own form before any password is posted. */
export async function fetchLoginForm(
    session: OwaSession,
    owaPage: HttpResponse,
    signal?: AbortSignal,
): Promise<LoginForm> {
    const res = await session.send({
        url: session.url(
            `/owa/auth/logon.aspx?replaceCurrent=1&url=${encodeURIComponent(session.url('/owa/'))}`,
        ),
        signal,
    });
    const form =
        res.status >= 200 && res.status < 300
            ? owaLoginForm(res.text(), res.url, session.base)
            : null;
    if (form) return form;
    const action = formActionOf(res.text());
    let target = action ?? '';
    try {
        if (action) target = safeUrlForLog(new URL(action.replaceAll('&amp;', '&'), res.url).href);
    } catch {
        /* the raw (already cleaned) text is shown instead */
    }
    log.warn(
        `auth: /owa/auth/logon.aspx → HTTP ${res.status}, ${action ? `form posts to ${target}` : 'no login form'}; password not sent`,
    );
    if (res.status >= 200 && res.status < 300 && action) {
        throw new OwaError(
            'server',
            `Страница входа на ${session.host} не похожа на форму OWA (отправляет данные на ${target}). Пароль не отправлен`,
            res.status,
        );
    }
    throw notOwa(session, owaPage);
}

/** A clear message for a server that answers but is not Outlook Web App. */
export function notOwa(session: OwaSession, page: HttpResponse): OwaError {
    const where = `${session.base}/owa/`;
    if (page.status === 404 || page.status === 410)
        return new OwaError(
            'server',
            `По адресу ${where} нет OWA (HTTP ${page.status}). Проверьте адрес сервера`,
            page.status,
        );
    if (page.status >= 500)
        return new OwaError(
            'server',
            `Сервер ${session.host} отвечает ошибкой (HTTP ${page.status})`,
            page.status,
        );
    if (page.status === 403)
        return new OwaError(
            'server',
            `Сервер ${session.host} запретил доступ (HTTP 403)`,
            page.status,
        );
    return new OwaError(
        'server',
        `Страница ${where} не похожа на Outlook Web App (HTTP ${page.status}). Проверьте адрес сервера`,
        page.status,
    );
}
