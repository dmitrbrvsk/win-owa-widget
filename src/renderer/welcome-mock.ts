import { type Lang } from '../shared/i18n';
import { type Snapshot } from '../shared/types';
import { privacyPolicyUrl, type WelcomeApi } from '../shared/welcome';

export function mockWelcome(
    snapshot: () => Snapshot,
    lang: () => Lang,
    go: (hash: string) => void,
): WelcomeApi {
    return {
        openWelcome: async () => go('#/welcome'),
        openPrivacyPolicy: async () => {
            window.open(privacyPolicyUrl(lang()), '_blank', 'noopener,noreferrer');
        },
        finishWelcome: async (openSettings, choices) => {
            const snap = snapshot();
            const first = !snap.settings.welcomeDone;
            if (first && choices) {
                snap.settings.launchAtLogin = choices.launchAtLogin;
                snap.updateNotice = { enabled: choices.checkUpdates };
            }
            snap.settings.welcomeDone = true;
            go(first || openSettings ? '#/settings' : '#/popup');
        },
    };
}
