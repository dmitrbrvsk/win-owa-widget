import { session } from 'electron';
import { randomUUID } from 'node:crypto';

import { parseConference } from '../shared/conference';

type TalkSend = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * The request goes through Electron's network stack (like the app's other requests), in its own
 * in-memory session with no cookies and no ambient Windows credentials. Only proxy settings are shared.
 */
function talkSend(url: string, init?: RequestInit): Promise<Response> {
    const ses = session.fromPartition('ktalk', { cache: false });
    ses.allowNTLMCredentialsForDomains('');
    return ses.fetch(url, init);
}

/** Each PUT uses a new, application-generated slug. No calendar data or Exchange credentials are sent. */
export async function newRoom(config: unknown, send: TalkSend = talkSend) {
    const c = parseConference(config);
    if (c.mode !== 'ktalk') throw new Error('Invalid space');
    const base = `https://${c.space}`;
    const slug = randomUUID();
    try {
        const response = await send(`${base}/api/rooms/${slug}`, {
            method: 'PUT',
            redirect: 'error',
            credentials: 'omit',
            signal: AbortSignal.timeout(15_000),
            headers: {
                'X-Auth-Token': c.token,
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            body: JSON.stringify({
                title: 'OWA Widget',
                enableLobby: false,
                enableSessionHalls: false,
                audioPolicy: 'none',
                videoPolicy: 'none',
                screenSharePolicy: 'none',
                maxVideoQuality: 0,
            }),
        });
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403) throw new Error('permission');
        if (
            !response.ok ||
            response.redirected ||
            response.headers.get('content-type')?.includes('text/html')
        )
            throw new Error('room');
        return `${base}/${slug}`;
    } catch (cause) {
        if (cause instanceof Error && cause.message === 'permission')
            throw new Error('Толк отклонил ключ или доступ / Check Talk permissions', {
                cause,
            });
        throw new Error('Проверьте комнаты в Толке перед повтором / Check Talk before retrying', {
            cause,
        });
    }
}
