import { randomUUID } from 'node:crypto';

import { retryAfter } from './errors';
import { deliveryUncertain } from './ewsMeeting';
import { type HttpResponse, OwaError } from './http';
import { OwaSession } from './owaSession';
import { isSessionStaleStatus } from './parse';
import { formEncode } from './payloads';

const OWA_BUILD = '15.2.1748.10';

export class OwaTransport extends OwaSession {
    // ---------- service.svc ----------

    async service(
        action: string,
        payload: unknown,
        mode: 'header' | 'body',
        extra?: {
            query?: Record<string, string>;
            headers?: Record<string, string>;
            signal?: AbortSignal;
        },
    ): Promise<HttpResponse> {
        const canary = await this.ensureCanary(extra?.signal);
        const qs = new URLSearchParams({ action, EP: '1', ...extra?.query });
        const json = JSON.stringify(payload);
        const correlation = `${randomUUID()}_${Date.now()}`;
        const headers: Record<string, string> = {
            'Content-Type':
                mode === 'body' ? 'application/json; charset=UTF-8' : 'application/json',
            Accept: '*/*',
            'X-OWA-CANARY': canary,
            Action: action,
            'X-Requested-With': 'XMLHttpRequest',
            'X-OWA-CorrelationId': correlation,
            'client-request-id': correlation,
            'X-OWA-ClientBuildVersion': OWA_BUILD,
            Origin: this.base,
            ...extra?.headers,
        };
        if (mode === 'header') headers['X-OWA-UrlPostData'] = formEncode(json);
        return this.send({
            method: 'POST',
            url: this.url(`/owa/service.svc?${qs.toString()}`),
            headers,
            body: mode === 'body' ? json : '',
            timeoutMs: 30_000,
            signal: extra?.signal,
        });
    }

    /** Runs `call`, re-authenticating once when the session went stale. */
    async withSession(
        call: () => Promise<HttpResponse>,
        what: string,
        { snippetChars = 300, signal }: { snippetChars?: number; signal?: AbortSignal } = {},
    ): Promise<HttpResponse> {
        let res = await call();
        if (isSessionStaleStatus(res.status)) {
            this.canary = undefined;
            await this.authenticate(signal);
            res = await call();
        }
        if (res.status < 200 || res.status >= 300) {
            const snippet = res.text().slice(0, snippetChars);
            if (isSessionStaleStatus(res.status))
                throw new OwaError('auth', `Сессия OWA отклонена (HTTP ${res.status})`, res.status);
            throw new OwaError(
                'server',
                `${what}: HTTP ${res.status}`,
                res.status,
                snippet,
                retryAfter(res.headers['retry-after']),
            );
        }
        return res;
    }

    // ---------- EWS: create a meeting, look up people ----------

    /**
     * One EWS call over the same session as `respond()`: a GET first on a fresh session (some servers
     * drop a POST on a new NTLM connection), one re-login when the session went stale, the same
     * headers. Only the configured server is ever addressed (`send` refuses any other origin).
     * Answers 200 and 500 (a SOAP fault) are handed back to be read; any other status is an error.
     * With `changes`, a network failure after the request may have reached the server is reported as
     * "unclear whether it was done", so that nobody sends the same invitation twice.
     */
    async ews(
        soap: string,
        action: string,
        what: string,
        timeoutMs: number,
        changes = false,
    ): Promise<HttpResponse> {
        if (!this.canary) await this.authenticate();
        let mayHaveReached = false;
        const call = async () => {
            mayHaveReached = true;
            const res = await this.send({
                method: 'POST',
                url: this.url('/EWS/Exchange.asmx'),
                headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: action },
                body: soap,
                timeoutMs,
            });
            // 401 / 440 / 449: the server turned the request down before doing anything, so repeating it cannot double it.
            if (isSessionStaleStatus(res.status)) mayHaveReached = false;
            return res;
        };
        try {
            let res = await call();
            if (isSessionStaleStatus(res.status)) {
                this.canary = undefined;
                await this.authenticate();
                res = await call();
            }
            if (isSessionStaleStatus(res.status))
                throw new OwaError('auth', `Сессия OWA отклонена (HTTP ${res.status})`, res.status);
            if (res.status !== 200 && res.status !== 500)
                throw new OwaError('server', `${what}: HTTP ${res.status}`, res.status);
            return res;
        } catch (e) {
            if (changes && mayHaveReached && deliveryUncertain(e)) {
                throw new OwaError(
                    'network',
                    'Нет ответа от сервера: встреча могла быть создана. Проверьте календарь, прежде чем отправлять ещё раз',
                    undefined,
                    (e as OwaError).detail,
                );
            }
            throw e;
        }
    }

    availability(body: string) {
        return this.withSession(
            () =>
                this.send({
                    method: 'POST',
                    url: this.url('/EWS/Exchange.asmx'),
                    headers: {
                        'Content-Type': 'text/xml; charset=utf-8',
                        SOAPAction:
                            '"http://schemas.microsoft.com/exchange/services/2006/messages/GetUserAvailability"',
                    },
                    body,
                    timeoutMs: 30_000,
                }),
            'GetUserAvailability',
            { snippetChars: 3000 }, // a SOAP fault names its ResponseCode after a long namespace preamble
        );
    }
}
