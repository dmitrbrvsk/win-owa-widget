import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { broadcast } from './broadcast';
import { extrasOwner } from './calendar-context';
import { describeError, log } from './log';
import { createMini } from './windows';

export function refreshMini() {
    const owner = extrasOwner();
    const enabled = runtime.extras.preferences(owner).mini;
    if (
        appWindows.mini &&
        (!enabled || appWindows.mini.owner !== owner || appWindows.mini.win.isDestroyed())
    ) {
        const { win } = appWindows.mini;
        appWindows.mini = undefined;
        if (!win.isDestroyed()) win.close();
    }
    if (!enabled || appWindows.mini) return;
    const win = createMini(runtime.service.settings.theme);
    appWindows.mini = { win, owner };
    win.once('closed', () => {
        if (appWindows.mini?.win !== win) return;
        appWindows.mini = undefined;
        if (runtime.quitting || owner !== extrasOwner()) return;
        try {
            runtime.extras.setPreferences(owner, { mini: false });
            broadcast();
        } catch (e) {
            log.warn(`mini: could not save closed state: ${describeError(e)}`);
        }
    });
}
