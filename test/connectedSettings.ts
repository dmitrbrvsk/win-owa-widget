import { DEFAULT_SETTINGS } from '../src/main/store.defaults';
import { type AppSettings } from '../src/shared/types';

/** Default settings with a server entered: the app itself ships without one. */
export function connectedSettings(): AppSettings {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.account.serverUrl = 'mail.example.test';
    return settings;
}
