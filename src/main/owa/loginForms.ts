import { clip, oneLine } from '../../shared/text';

// ---------- CANARY ----------

// Every quantifier is bounded: a page is the server's to write, and an unbounded `[^"]*` after a
// phrase that repeats a million times makes the scan quadratic.
const CANARY_PATTERNS = [
    /"canary"\s{0,32}:\s{0,32}"([^"]{1,512})"/i,
    /name="canary"\s{1,32}value="([^"]{1,512})"/i,
    /name="canary" content="([^"]{1,512})"/i,
    /var\s{1,32}g_canary\s{0,32}=\s{0,32}"([^"]{1,512})"/i,
    // Anchor at the closing quote; repeated keywords without a quote cannot trigger overlapping scans.
    /"(?<=X-OWA-CANARY[^"]{0,200}")\s{0,32},\s{0,32}"([^"]{1,512})"/i,
    /data-canary="([^"]{1,512})"/i,
    /canary:\s{0,32}'([^']{1,512})'/i,
];

/** The token is near the top of OWA's page; a multi-megabyte answer is not scanned to the end. */
const MAX_CANARY_SCAN = 4 * 1024 * 1024;

export function extractCanaryFromHtml(html: string): string | undefined {
    const text = html.length > MAX_CANARY_SCAN ? html.slice(0, MAX_CANARY_SCAN) : html;
    for (const re of CANARY_PATTERNS) {
        const m = re.exec(text);
        if (m?.[1]) return m[1];
    }
    return undefined;
}

/** The canary goes into a request header: only a plain token is accepted, never line breaks or spaces. */
export function validCanary(v: string | undefined): string | undefined {
    return v && v.length <= 512 && /^[A-Za-z0-9._~+/=%-]+$/.test(v) ? v : undefined;
}

// ---------- Forms login ----------

export interface LoginForm {
    action: string;
    hiddenFields: Array<[string, string]>;
    referer: string;
}

export function fallbackLoginForm(base: string): LoginForm {
    return {
        action: `${base}/owa/auth.owa`,
        hiddenFields: [
            ['destination', `${base}/owa/?bFS=1`],
            ['flags', '4'],
            ['forcedownlevel', '0'],
            ['isUtf8', '1'],
        ],
        referer: `${base}/owa/auth/logon.aspx`,
    };
}

/** A logon page is a few KB; the rest of a huge answer is not read, and each tag is looked at once. */
const MAX_FORM_HTML = 256 * 1024;

const MAX_HIDDEN_FIELDS = 64;

/** A tag's attribute value, either quote style. The tag text is already cut to one tag, so this is bounded. */
function attr(tag: string, name: string): string | undefined {
    const m = new RegExp(String.raw`[\s"']${name}\s{0,8}=\s{0,8}(?:"([^"]*)"|'([^']*)')`, 'i').exec(
        tag,
    );
    return m ? (m[1] ?? m[2]) : undefined;
}

/** Start tags of the given names, in order. `[^<>]` keeps each match inside one tag, so the scan is linear. */
function* tags(html: string, ...names: string[]): Generator<{ name: string; text: string }> {
    const re = new RegExp(String.raw`<(${names.join('|')})(?=[\s/>])[^<>]{0,4000}>`, 'gi');
    for (const m of html.slice(0, MAX_FORM_HTML).matchAll(re))
        yield { name: m[1].toLowerCase(), text: m[0] };
}

/**
 * Reads the logon form. An absolute `action` is accepted only on the origin that served the page
 * (federation posts back to itself); a form that points somewhere else keeps /owa/auth.owa.
 */
export function parseLoginForm(html: string, pageUrl: string, base: string): LoginForm {
    const fallback = fallbackLoginForm(base);
    const page = new URL(pageUrl);
    let { action } = fallback;
    let formSeen = false;
    const hidden: Array<[string, string]> = [];
    for (const t of tags(html, 'form', 'input')) {
        if (t.name === 'form') {
            const raw = attr(t.text, 'action');
            if (formSeen || raw === undefined) continue;
            formSeen = true;
            try {
                const resolved = new URL(raw.replaceAll('&amp;', '&'), pageUrl);
                if (
                    resolved.protocol === 'https:' &&
                    resolved.host.toLowerCase() === page.host.toLowerCase()
                )
                    action = resolved.href;
            } catch {
                /* keep default */
            }
        } else if (
            hidden.length < MAX_HIDDEN_FIELDS &&
            attr(t.text, 'type')?.toLowerCase() === 'hidden'
        ) {
            const name = attr(t.text, 'name');
            if (name) hidden.push([clip(name, 256), clip(attr(t.text, 'value') ?? '', 4096)]);
        }
    }
    return {
        action,
        hiddenFields: hidden.length ? hidden : fallback.hiddenFields,
        referer: pageUrl,
    };
}

/**
 * The only form a password may be posted to: OWA's own forms-based authentication, which always
 * posts to `…/auth.owa` over https on the same host and port and has a password field. A 404 page,
 * a portal or a reverse-proxy login page gets null, and the caller explains instead of sending the password.
 */
export function owaLoginForm(html: string, pageUrl: string, base: string): LoginForm | null {
    let hasPassword = false;
    for (const t of tags(html, 'input')) {
        if (
            attr(t.text, 'type')?.toLowerCase() === 'password' ||
            /^(?:password|passwd)$/i.test(attr(t.text, 'name') ?? '')
        ) {
            hasPassword = true;
            break;
        }
    }
    if (!hasPassword) return null;
    const raw = formActionOf(html);
    if (!raw) return null;
    try {
        const action = new URL(raw.replaceAll('&amp;', '&'), pageUrl);
        // A cleartext action would send the password where anyone on the path can read it, even from a trusted host.
        if (action.protocol !== 'https:') return null;
        if (!/\/auth\.owa$/i.test(action.pathname)) return null;
        if (action.host.toLowerCase() !== new URL(base).host.toLowerCase()) return null;
    } catch {
        return null;
    }
    return parseLoginForm(html, pageUrl, base);
}

/** Where a page's first form posts, for an error message (cleaned: it is the server's text). */
export function formActionOf(html: string): string | undefined {
    for (const t of tags(html, 'form')) {
        const raw = attr(t.text, 'action');
        if (raw !== undefined) return oneLine(raw, 300);
    }
    return undefined;
}

export function loginFormBody(form: LoginForm, username: string, password: string): string {
    const params = form.hiddenFields.filter(
        ([k]) => !['username', 'password', 'passwd', 'passwordText'].includes(k),
    );
    params.push(['username', username], ['password', password], ['passwordText', '']);
    return params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

/**
 * Did a login attempt that produced no CANARY land on OWA's own logon page (→ wrong password),
 * or never reach OWA at all (proxy 404 with VPN off, captive portal → connectivity)?
 */
export function looksLikeOwaLogon(finalUrl: string | undefined, body: string): boolean {
    if (finalUrl) {
        try {
            if (new URL(finalUrl).pathname.toLowerCase().includes('logon.aspx')) return true;
        } catch {
            /* ignore */
        }
    }
    const html = body.slice(0, 64_000).toLowerCase();
    if (html.includes('logon.aspx') || html.includes('auth_logon')) return true;
    const hasPasswd = html.includes('name="passwd"');
    const hasHidden =
        html.includes('name="destination"') ||
        html.includes('name="flags"') ||
        html.includes('name="isutf8"');
    return hasPasswd && hasHidden;
}

/** 401 / 440 (session timeout) / 449 (retry with: stale cookie after SSO): re-authenticate once. */
export function isSessionStaleStatus(status: number): boolean {
    return status === 401 || status === 440 || status === 449;
}
