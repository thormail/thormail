import type { RequestHandler } from 'express';
import { HttpError } from '../http/errors.ts';

const WINDOW_MS = 60_000;

/** Limits the requests of each workspace per minute, counted in this process. Use it after the API key check. */
export function limitRequests(maxRequests: number): RequestHandler {
    let counts = new Map<string, number>();
    let resetAt = 0;

    return (_request, response, next) => {
        const now = Date.now();
        if (now >= resetAt) {
            counts = new Map();
            resetAt = now + WINDOW_MS;
        }
        const workspaceId: string = response.locals.workspaceId;
        const count = (counts.get(workspaceId) ?? 0) + 1;
        counts.set(workspaceId, count);

        response.set({
            'X-RateLimit-Limit': String(maxRequests),
            'X-RateLimit-Remaining': String(Math.max(0, maxRequests - count)),
            'X-RateLimit-Reset': String(Math.ceil(resetAt / 1000))
        });
        if (count > maxRequests) {
            const retryAfter = Math.ceil((resetAt - now) / 1000);
            response.set('Retry-After', String(retryAfter));
            throw new HttpError(429, 'Rate limit exceeded for this workspace', { retryAfter });
        }
        next();
    };
}
