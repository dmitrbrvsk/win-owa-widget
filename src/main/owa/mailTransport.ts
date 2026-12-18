// Mail transport over the existing OWA session: service.svc JSON, sessiondata, attachments and EWS send.
import { type HttpRequest, type HttpResponse } from './http';
import { SEND_ITEM_ACTION } from './mailSendSoap';

export interface MailTransport {
    serviceJson(action: string, payload: unknown): Promise<HttpResponse>;
    sessionData(): Promise<HttpResponse>;
    attachment(id: string): Promise<HttpResponse>;
    sendMessage(soap: string): Promise<HttpResponse>;
    timeZone(): Promise<string>;
}

export interface MailTransportHost {
    service(action: string, payload: unknown): Promise<HttpResponse>;
    ensureCanary(): Promise<string>;
    send(req: HttpRequest): Promise<HttpResponse>;
    withSession(call: () => Promise<HttpResponse>, what: string): Promise<HttpResponse>;
    ewsSend(soap: string): Promise<HttpResponse>;
    url(path: string): string;
    base: string;
    timeZone(): Promise<string>;
}

/** An email attachment may be large; the server sends the whole file in one answer. */
export const MAIL_ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024;

export function createMailTransport(host: MailTransportHost): MailTransport {
    return {
        serviceJson: (action, payload) => host.service(action, payload),
        sessionData: () =>
            host.withSession(async () => {
                const canary = await host.ensureCanary();
                return host.send({
                    method: 'POST',
                    url: host.url('/owa/sessiondata.ashx?appcacheclient=0'),
                    headers: {
                        Accept: '*/*',
                        'X-OWA-CANARY': canary,
                        'X-Requested-With': 'XMLHttpRequest',
                        Origin: host.base,
                    },
                    body: '',
                    timeoutMs: 30_000,
                });
            }, 'sessiondata'),
        attachment: (id) =>
            host.withSession(async () => {
                const canary = await host.ensureCanary();
                const query = new URLSearchParams({ id }).toString().replaceAll('+', '%2B');
                return host.send({
                    method: 'GET',
                    url: host.url(
                        `/owa/service.svc/s/GetFileAttachment?${query}&X-OWA-CANARY=${encodeURIComponent(canary)}`,
                    ),
                    headers: { Accept: '*/*' },
                    timeoutMs: 60_000,
                    maxBytes: MAIL_ATTACHMENT_MAX_BYTES,
                });
            }, 'GetFileAttachment'),
        sendMessage: (soap) => host.ewsSend(soap),
        timeZone: () => host.timeZone(),
    };
}

export { SEND_ITEM_ACTION };
