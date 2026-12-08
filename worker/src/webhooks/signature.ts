import { createHmac } from 'node:crypto';

/**
 * The value of X-ThorMail-Signature: proves that ThorMail wrote the body, and when. The application repeats it with its API key,
 * which never travels. The format is in docs/contracts/api/send.md.
 */
export function signBody(body: string, apiKey: string, now = Date.now()): string {
    const time = Math.floor(now / 1000);
    return `t=${time},v1=${createHmac('sha256', apiKey).update(`${time}.${body}`).digest('hex')}`;
}
