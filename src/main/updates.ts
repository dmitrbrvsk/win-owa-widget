import { net, session, shell } from 'electron';

import { type UpdateCheckResult } from '../shared/types';
import { installerDigest, releaseInfo, RELEASES_API } from '../shared/updates';

import { RequestGate } from './limits';
import { ReleaseUnavailable } from './release-unavailable';

/** Manual and scheduled release checks and the final pre-install check use this transport. No Exchange cookies or credentials. */
export class UpdateChecker {
    private readonly gate = new RequestGate(1, 6, 60_000);
    // Publish the URL and digest together. Starting a request is not a change of installer.
    private verified?: { url: string; digest?: string };
    get installerSha256() {
        return this.verified?.digest;
    }
    async check(current: string): Promise<UpdateCheckResult> {
        let release: () => void;
        try {
            release = this.gate.enter();
        } catch (error) {
            throw new ReleaseUnavailable((error as Error).message);
        }
        try {
            const ses = session.fromPartition('updates', { cache: false });
            ses.allowNTLMCredentialsForDomains('');
            const raw = await new Promise<unknown>((resolve, reject) => {
                const req = net.request({
                    url: RELEASES_API,
                    method: 'GET',
                    session: ses,
                    useSessionCookies: false,
                    redirect: 'manual',
                    credentials: 'omit',
                });
                req.setHeader('Accept', 'application/vnd.github+json');
                req.setHeader('User-Agent', 'OWA-Widget');
                let settled = false;
                const finish = (error?: Error, value?: unknown) => {
                    if (settled) return;
                    settled = true;
                    // eslint-disable-next-line @typescript-eslint/no-use-before-define -- finish is invoked only by asynchronous request or timer callbacks after timer initialization.
                    clearTimeout(timer);
                    if (error) {
                        req.abort();
                        reject(error);
                    } else resolve(value);
                };
                const timer = setTimeout(
                    () =>
                        finish(
                            new ReleaseUnavailable(
                                'GitHub не ответил вовремя. Повторите проверку позже',
                            ),
                        ),
                    10_000,
                );
                req.on('login', (_info, callback) => callback());
                req.on('redirect', () =>
                    finish(new Error('GitHub перенаправил запрос: проверка остановлена')),
                );
                req.on('error', () =>
                    finish(
                        new ReleaseUnavailable(
                            'Не удалось связаться с GitHub. Проверьте интернет или прокси',
                        ),
                    ),
                );
                req.on('response', (response) => {
                    if (response.statusCode !== 200) {
                        const code = response.statusCode;
                        const limited = code === 403 || code === 429;
                        const message = limited
                            ? 'GitHub временно ограничил запросы. Повторите позже'
                            : `GitHub: HTTP ${code}`;
                        finish(
                            limited || code === 408 || code >= 500
                                ? new ReleaseUnavailable(message)
                                : new Error(message),
                        );
                        return;
                    }
                    let size = 0;
                    const chunks: Buffer[] = [];
                    response.on('data', (chunk: Buffer) => {
                        size += chunk.length;
                        if (size > 128 * 1024) finish(new Error('Ответ GitHub слишком большой'));
                        else if (!settled) chunks.push(Buffer.from(chunk));
                    });
                    response.on('error', () =>
                        finish(
                            new ReleaseUnavailable('Ответ GitHub не удалось получить полностью'),
                        ),
                    );
                    response.on('end', () => {
                        if (settled) return;
                        try {
                            finish(undefined, JSON.parse(Buffer.concat(chunks).toString('utf8')));
                        } catch {
                            finish(new Error('Не удалось прочитать ответ GitHub'));
                        }
                    });
                });
                req.end();
            });
            const info = releaseInfo(raw, current);
            this.verified =
                info.result.status === 'available'
                    ? {
                          url: info.url,
                          digest: installerDigest(raw, info.result.latestVersion, process.arch),
                      }
                    : undefined;
            return info.result;
        } catch (error) {
            if (!(error instanceof ReleaseUnavailable)) this.verified = undefined;
            throw error;
        } finally {
            release();
        }
    }
    async open(): Promise<void> {
        if (!this.verified) throw new Error('Сначала проверьте наличие новой версии');
        await shell.openExternal(this.verified.url);
    }
}
