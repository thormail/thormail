const CONFIG = /(<script id="config" type="application\/json">)[^<]*(<\/script>)/;
const POLICY = /\s*<meta http-equiv="Content-Security-Policy"[^>]*>/;
const CHARSET = '<meta charset="utf-8">';

/** The scripts only come from the dashboard. The frames with the messages have this policy too, and they need images and fonts from anywhere. */
function createPolicy(apiBase: string): string {
    const origin = apiBase && new URL(apiBase).origin;
    const api = origin && ` ${origin} ${origin.replace(/^http/, 'ws')}`;
    return [
        "default-src 'self'", `connect-src 'self'${api}`, "style-src 'self' 'unsafe-inline'", 'img-src * data:', 'font-src * data:',
        "object-src 'none'", "base-uri 'none'", "form-action 'self'"
    ].join('; ');
}

/**
 * `PUBLIC_API_URL`, the same name as in the `.env` of Docker. Without it, `NUXT_PUBLIC_API_BASE`, the name of the older
 * versions, which installations made by hand can still have.
 * @throws If the variable is not a web address.
 */
export function readApiBase(environment: Record<string, string | undefined>): string {
    const name = environment.PUBLIC_API_URL?.trim() ? 'PUBLIC_API_URL' : 'NUXT_PUBLIC_API_BASE';
    const apiBase = environment[name]?.trim().replace(/\/+$/, '') ?? '';
    if (apiBase && !/^https?:$/.test(URL.parse(apiBase)?.protocol ?? '')) {
        throw new Error(`${name} must be an http or https address`);
    }
    return apiBase;
}

/**
 * Writes in the page the address of the API and the security policy that belongs to it. The build does it, so the result
 * works in any static hosting, and the server of the Docker image does it again with the address that it gets when it starts.
 * @param apiBase Empty when the dashboard and the API have the same address.
 */
export function configurePage(html: string, apiBase: string): string {
    if (!CONFIG.test(html) || !html.includes(CHARSET)) throw new Error('The page has no place for the configuration');
    // "<" is escaped, so the value can never close the script.
    const config = JSON.stringify({ apiBase }).replaceAll('<', '\\u003c');
    return html
        .replace(CONFIG, (_, open, close) => `${open}${config}${close}`)
        .replace(POLICY, '')
        .replace(CHARSET, () => `${CHARSET}\n    <meta http-equiv="Content-Security-Policy" content="${createPolicy(apiBase)}">`);
}
