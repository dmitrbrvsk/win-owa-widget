import { expect, it, vi } from 'vitest';

import { createElectronUpdaterInstaller } from '../src/main/electron-updater-driver';
import { log } from '../src/main/log';

vi.mock('../src/main/log', () => ({
    log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('electron-updater', async () => {
    const { EventEmitter } = await import('node:events');
    return {
        // eslint-disable-next-line unicorn/prefer-event-target -- NsisUpdater emits Node events.
        NsisUpdater: class extends EventEmitter {
            httpExecutor = { createRequest: vi.fn() };
            stagingUserIdPromise = {};
            logger?: Record<'info' | 'warn' | 'error', (value: unknown) => void>;

            async checkForUpdates() {
                const error = Object.assign(
                    new Error(
                        'https://example.invalid/?p=QUERY_MARKER\nData: BODY_MARKER\nHeaders: HEADER_MARKER',
                    ),
                    { statusCode: 503 },
                );
                this.logger?.info(error.message);
                this.logger?.warn(error);
                this.logger?.error(error.stack);
                this.emit('error', error);
                throw error;
            }
        },
    };
});

it('keeps response data out of both updater logs and error notifications', async () => {
    const installer = createElectronUpdaterInstaller();
    const onError = vi.fn();
    installer.onError(onError);
    await expect(installer.download('1.13.0')).rejects.toThrow();
    expect(onError).toHaveBeenCalledOnce();
    const lines = [log.info, log.warn, log.error, onError].flatMap((fn) =>
        vi.mocked(fn).mock.calls.flat(),
    );
    expect(lines.join(' ')).not.toContain('MARKER');
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('503'));
});
