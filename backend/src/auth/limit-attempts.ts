import type { RequestHandler } from 'express';
import { HttpError } from '../http/errors.ts';
import type { Counters } from './counters.ts';

const WINDOW_SECONDS = 60;

/** Limits how many times per minute one address can use a sensitive action. TRUST_PROXY_HOPS decides which address it is. */
export function limitAttempts(counters: Counters, action: string, maxPerMinute: number): RequestHandler {
    return async (request, response, next) => {
        const { count, secondsLeft } = await counters.increment(`address:${action}:${request.ip}`, WINDOW_SECONDS);
        response.set({
            'X-RateLimit-Limit': String(maxPerMinute),
            'X-RateLimit-Remaining': String(Math.max(0, maxPerMinute - count)),
            'X-RateLimit-Reset': String(Math.ceil(Date.now() / 1000) + secondsLeft)
        });
        if (count > maxPerMinute) {
            response.set('Retry-After', String(secondsLeft));
            throw new HttpError(429, 'Too many requests, please try again later', { retryAfter: secondsLeft });
        }
        next();
    };
}
