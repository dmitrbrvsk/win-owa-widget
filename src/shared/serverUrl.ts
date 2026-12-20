// What the person typed as the server address → https://host. Shared by the settings page (live
// hint under the field) and the main process (the only place that decides what is connected to).

export const MAX_SERVER_URL_LENGTH = 4096;

export type ServerUrlProblem = 'empty' | 'email' | 'invalid' | 'http' | 'bare';

export type ServerUrlCheck =
    | { ok: true; url: string; host: string }
    | { ok: false; problem: ServerUrlProblem; detail?: string };

function parseServerUrl(input: string): ServerUrlCheck {
    if (input.length > MAX_SERVER_URL_LENGTH) return { ok: false, problem: 'invalid' };
    let cleaned = input.trim();
    if (!cleaned) return { ok: false, problem: 'empty' };
    // "name@company.ru" is a mailbox, not a server: the host after "@" is usually the public web site.
    if (cleaned.includes('@')) return { ok: false, problem: 'email' };
    if (!/^https?:\/\//i.test(cleaned)) cleaned = `https://${cleaned}`;
    let u: URL;
    try {
        u = new URL(cleaned);
    } catch {
        return { ok: false, problem: 'invalid' };
    }
    // Credentials never travel over cleartext HTTP.
    if (u.protocol !== 'https:') return { ok: false, problem: 'http' };
    if (!u.hostname.includes('.') && u.hostname !== 'localhost')
        return { ok: false, problem: 'bare', detail: u.hostname };
    return { ok: true, url: `https://${u.host}`, host: u.hostname };
}

function oversized(host: string) {
    // Check ASCII length after IDN conversion. A final root dot and the port are separate.
    const name = host.endsWith('.') ? host.slice(0, -1) : host;
    return name.length > 253 || name.split('.').some((label) => label.length > 63);
}

export function checkServerUrl(input: string): ServerUrlCheck {
    const parsed = parseServerUrl(input);
    return parsed.ok && oversized(parsed.host) ? { ok: false, problem: 'invalid' } : parsed;
}

/**
 * Storage only. Older versions saved canonical host[:port] values before enforcing DNS limits.
 * Keep their distinct owner keys so users can repair or remove them. Connections and new
 * settings always go through checkServerUrl, which refuses these names.
 */
export function storedServerKey(input: string): string {
    const parsed = parseServerUrl(input);
    if (!parsed.ok) return '';
    const key = new URL(parsed.url).host;
    return oversized(parsed.host) && input !== key ? '' : key;
}

/** `host[:port]` in lower case for a usable server address, '' otherwise: the identity a stored password and every request are bound to. */
export function serverKey(input: string): string {
    const check = checkServerUrl(input);
    return check.ok ? new URL(check.url).host.toLowerCase() : '';
}

/** Wording for the main process, which speaks Russian in its errors. */
export const SERVER_URL_MESSAGES_RU: Record<ServerUrlProblem, (detail?: string) => string> = {
    empty: () => 'Укажите адрес сервера OWA',
    email: () =>
        'Это адрес почты, а не сервера. Нужен адрес Outlook Web App из адресной строки браузера, например mail.company.ru',
    invalid: () => 'Некорректный адрес сервера',
    http: () => 'Нужен адрес с https://',
    bare: (d) =>
        `Адрес «${d}» не похож на имя сервера — укажите полное имя, например mail.company.ru`,
};

export function serverUrlError(check: ServerUrlCheck): string | undefined {
    return check.ok ? undefined : SERVER_URL_MESSAGES_RU[check.problem](check.detail);
}
