import type { RequestHandler } from 'express';

/** Lets the pages of these addresses call the backend from a browser. */
export function allowOrigins(allowed: '*' | string[]): RequestHandler {
    return (request, response, next) => {
        const origin = request.get('origin');
        if (allowed === '*') {
            response.set('Access-Control-Allow-Origin', '*');
        } else {
            response.vary('Origin');
            if (origin && allowed.includes(origin)) response.set('Access-Control-Allow-Origin', origin);
        }
        if (request.method !== 'OPTIONS') return next();

        response.vary('Access-Control-Request-Headers');
        response.set('Access-Control-Allow-Methods', 'GET,HEAD,PUT,PATCH,POST,DELETE');
        const headers = request.get('access-control-request-headers');
        if (headers) response.set('Access-Control-Allow-Headers', headers);
        response.status(204).end();
    };
}
