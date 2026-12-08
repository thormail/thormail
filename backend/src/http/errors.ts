import type { Logger } from '@thormail/shared/logger';
import type { ErrorRequestHandler } from 'express';
import { BusyError } from '../lib/batcher.ts';

const BUSY_RETRY_SECONDS = 5;

/** An error that the caller can see. Any other error answers 500 without details. */
export class HttpError extends Error {
    readonly status: number;
    readonly code: string | undefined;
    readonly details: Record<string, unknown>;

    constructor(status: number, message: string, { code, ...details }: { code?: string | undefined; [detail: string]: unknown } = {}) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

function toHttpError(error: unknown): HttpError | undefined {
    if (error instanceof HttpError) return error;
    if (error instanceof BusyError) return new HttpError(503, 'The server is busy, try again', { code: 'busy' });
    // Errors of the body parser.
    const { type, status } = error as { type?: unknown; status?: unknown };
    if (type === 'entity.too.large') {
        return new HttpError(413, 'Payload Too Large', {
            code: 'payload_too_large', message: 'The request entity is larger than the server allows.'
        });
    }
    if (type === 'entity.parse.failed') {
        return new HttpError(400, 'Invalid JSON', { code: 'invalid_json', message: 'The request body contains invalid JSON.' });
    }
    return typeof status === 'number' && status >= 400 && status < 500 ? new HttpError(status, 'Invalid request') : undefined;
}

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
    return (error, request, response, next) => {
        if (response.headersSent) return next(error);
        const known = toHttpError(error);
        if (!known) {
            logger.error('Request failed', { error, method: request.method, path: request.path });
            response.status(500).json({ error: 'Internal Server Error', code: 'internal_server_error' });
            return;
        }
        if (known.status === 503) response.set('Retry-After', String(BUSY_RETRY_SECONDS));
        response.status(known.status).json({ error: known.message, code: known.code, ...known.details });
    };
}
