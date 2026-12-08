import { type Request, type Response, Router } from 'express';
import type { Pool } from 'pg';
import { UUID } from '@thormail/shared/uuid';
import { readObject } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import type { ApiKeyCheck } from './api-key.ts';
import { findJobStatus } from './job-status.ts';
import type { MessageService, Sender } from './message-service.ts';
import { limitRequests } from './request-limit.ts';

const readSender = (request: Request, response: Response): Sender => ({
    workspaceId: response.locals.workspaceId,
    headers: request.headers,
    idempotencyKey: request.get('x-idempotency-key')
});

/** The public API. Its contract is in docs/contracts/api/send.md. */
export function createMessageRoutes({ pool, messages, apiKeys, requestsPerMinute }: {
    pool: Pool;
    /** Of each workspace and backend process, for each group: single sends with status, and batches. */
    requestsPerMinute: number;
    messages: MessageService;
    apiKeys: ApiKeyCheck;
}): Router {
    const router = Router();
    const limitSingle = limitRequests(requestsPerMinute);
    const limitBatch = limitRequests(requestsPerMinute);
    router.use(apiKeys.middleware);

    router.post('/send', limitSingle, async (request, response) => {
        const id = await messages.accept(readSender(request, response), readObject(request.body));
        response.status(202).json({ id, status: 'accepted' });
    });

    router.post('/send-batch', limitBatch, async (request, response) => {
        const ids = await messages.acceptBatch(readSender(request, response), readObject(request.body));
        response.status(202).json({ status: 'accepted', count: ids.length, ids });
    });

    router.get('/status/:id', limitSingle, async (request, response) => {
        const jobId = String(request.params.id);
        if (!UUID.test(jobId)) throw new HttpError(400, 'Invalid ID format');
        const job = await findJobStatus(pool, { workspaceId: response.locals.workspaceId, jobId });
        if (!job) throw new HttpError(404, 'Job not found');
        response.json(job);
    });
    return router;
}
