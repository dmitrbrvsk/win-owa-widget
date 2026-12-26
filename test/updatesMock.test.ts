import { expect, it } from 'vitest';

import { mockUpdatesApi } from '../src/renderer/updates-mock';
import { type UpdateNoticeState } from '../src/shared/update-notice';

const version = '1.13.0';
const signed = { enabled: true, availableVersion: version, canInstall: true };
it('keeps the demo download in Settings until explicitly deferred', async () => {
    let state: UpdateNoticeState = signed;
    const demo = mockUpdatesApi({
        version: () => '1.12.0',
        notice: () => state,
        update: (next) => {
            state = next;
        },
    });
    await demo.downloadUpdate(version);
    await demo.setUpdateNotifications(false);
    expect(state.manualVersion).toBe(version);
    expect(state.install?.phase).toBe('downloaded');
    await demo.installUpdate(version);
    await demo.setUpdateNotifications(true);
    await demo.deferUpdate(version, false);
    expect(state.availableVersion).toBeUndefined();
    await expect(demo.downloadUpdate(version)).rejects.toThrow();
    await demo.checkForUpdates();
    expect(state.manualVersion).toBe(version);
});
