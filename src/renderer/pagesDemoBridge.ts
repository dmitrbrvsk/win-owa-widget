// GitHub Pages embeds the fictional browser app in a sandboxed frame.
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

export function postPagesDemo(type: 'route' | 'theme' | 'close', value?: string) {
    if (window.parent !== window) window.parent.postMessage({ channel: CHANNEL, type, value }, '*');
}

async function openScenario(api: OwaApi, scenario: string) {
    await api.setPrivacyMode(false);
    const { events } = await api.getSnapshot();
    const openMeeting = (match: (event: CalendarEvent) => boolean) =>
        api.openCalendar({ eventId: events.find(match)?.id });
    switch (scenario) {
        case 'workday':
            return api.openCalendar();
        case 'meeting':
            return openMeeting((e) => e.title.startsWith('Дизайн-ревью'));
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

export function connectPagesDemo(api: OwaApi) {
    if (window.parent === window) return;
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
                void openScenario(api, value);
            if (type === 'theme' && (value === 'light' || value === 'dark'))
                void api
                    .getSnapshot()
                    .then(({ settings }) =>
                        api.saveSettings({ settings: { ...settings, theme: value } }),
                    );
        }
    });
    let theme: string | undefined;
    api.onSnapshot((value) => {
        if ('sequence' in value) return;
        const next = value.settings.theme;
        if (next === theme || next === 'system') return;
        theme = next;
        postPagesDemo('theme', next);
    });
    sendRoute();
}
