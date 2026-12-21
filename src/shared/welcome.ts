import { type Lang } from './i18n';

export interface WelcomeChoices {
    launchAtLogin: boolean;
    checkUpdates: boolean;
}

export interface WelcomeApi {
    openWelcome(): Promise<void>;
    finishWelcome(openSettings: boolean, choices?: WelcomeChoices): Promise<void>;
    openPrivacyPolicy(): Promise<void>;
}

export function privacyPolicyUrl(lang: Lang) {
    return `https://github.com/dmitrbrvsk/win-owa-widget/blob/master/PRIVACY${lang === 'en' ? '.en' : ''}.md`;
}
