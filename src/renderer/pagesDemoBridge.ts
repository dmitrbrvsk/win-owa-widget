// GitHub Pages embeds the fictional browser app in a sandboxed frame.
import { resolveLang } from '../shared/i18n';
import { type CalendarEvent, type OwaApi } from '../shared/types';

const CHANNEL = 'owa-widget-landing';
const SCENARIOS = new Set([
    'workday',
    'meeting',
    'recurrence',
    'availability',
    'template',
    'reminders',
    'mini',
    'stats',
]);

export function postPagesDemo(
    type: 'route' | 'theme' | 'language' | 'close' | 'review' | 'status',
    value?: string,
) {
    if (window.parent !== window) window.parent.postMessage({ channel: CHANNEL, type, value }, '*');
}

async function openScenario(api: OwaApi, scenario: string, reviewEventId: string | undefined) {
    await api.setPrivacyMode(false);
    const { events } = await api.getSnapshot();
    const openMeeting = (match: (event: CalendarEvent) => boolean) =>
        api.openCalendar({ eventId: events.find(match)?.id });
    switch (scenario) {
        case 'workday':
            return api.openCalendar();
        case 'meeting':
            return api.openCalendar({ eventId: reviewEventId });
        case 'recurrence':
            return openMeeting((e) => e.isOrganizer && e.isRecurring === true);
        case 'availability':
            return api.openAvailability();
        case 'template':
            return api.openCreateMeeting();
        case 'reminders':
            return api.openSettings();
        case 'mini':
            location.hash = '#/mini';
            break;
        case 'stats':
            return api.openStats();
        default:
            break;
    }
}

async function applyDemoPreferences(api: OwaApi, value: unknown) {
    if (!value || typeof value !== 'object' || !('theme' in value) || !('language' in value))
        return;
    const { theme, language } = value;
    if ((theme !== 'light' && theme !== 'dark') || (language !== 'ru' && language !== 'en')) return;

    const { settings } = await api.getSnapshot();
    if (settings.theme === theme && settings.language === language) return;
    await api.saveSettings({ settings: { ...settings, theme, language } });
}

export function connectPagesDemo(api: OwaApi, reviewEventId: string | undefined) {
    if (window.parent === window) return;
    document.documentElement.dataset.landing = 'true';
    const sendRoute = () => postPagesDemo('route', location.hash.replace(/^#\/?/, '') || 'popup');
    window.addEventListener('hashchange', sendRoute);
    window.addEventListener('message', (event) => {
        if (event.source !== window.parent) return;
        const command: unknown = event.data;
        if (command === 'owa-widget-landing-home') {
            void api.setPrivacyMode(false).then(() => {
                location.hash = '#/popup';
            });
        } else if (command === 'owa-widget-landing-privacy') {
            location.hash = '#/popup';
            void api.setPrivacyMode(true);
        } else if (
            command &&
            typeof command === 'object' &&
            'channel' in command &&
            command.channel === CHANNEL
        ) {
            const { type, value } = command as { type?: unknown; value?: unknown };
            if (type === 'scenario' && typeof value === 'string' && SCENARIOS.has(value))
                void openScenario(api, value, reviewEventId);
            if (type === 'preferences') void applyDemoPreferences(api, value);
            // A cached landing page may still send only the theme.
            if (type === 'theme' && (value === 'light' || value === 'dark'))
                void api
                    .getSnapshot()
                    .then(({ settings }) =>
                        api.saveSettings({ settings: { ...settings, theme: value } }),
                    );
        }
    });
    let theme: string | undefined;
    let language = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'ru';
    document.documentElement.lang = language;
    api.onSnapshot((value) => {
        if ('sequence' in value) return;
        const preferences = value.settings;
        if (preferences.theme !== theme && preferences.theme !== 'system') {
            theme = preferences.theme;
            postPagesDemo('theme', theme);
        }
        const nextLanguage = resolveLang(preferences.language);
        if (nextLanguage !== language) {
            language = nextLanguage;
            document.documentElement.lang = language;
            postPagesDemo('language', language);
        }
    });
    sendRoute();
    // Keep the landing countdown on the same minute boundary as the demo meeting.
    void api.getSnapshot().then(({ events }) => {
        const review = events.find((event) => event.id === reviewEventId);
        if (review) postPagesDemo('review', review.start);
    });
}
