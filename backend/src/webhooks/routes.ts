import type { IncomingMessage } from 'node:http';
import { Router } from 'express';
import type { WebhookService } from './webhook-service.ts';

/** Users save this address in their providers, so it never changes. */
/** @param readRawBody The bytes of the request, as the provider signed them. */
export function createWebhookRoutes(webhooks: WebhookService, readRawBody: (request: IncomingMessage) => Buffer): Router {
    const router = Router();
    router.post('/:workspaceId/:identifier', async (request, response) => {
        const results = await webhooks.receive({
            workspaceId: request.params.workspaceId.toLowerCase(),
            identifier: request.params.identifier,
            event: request.body,
            headers: request.headers,
            rawBody: readRawBody(request)
        });
        response.json(results
            ? { status: 'ok', processed: results.length, results }
            : { status: 'ignored', reason: 'adapter_not_found' });
    });
    return router;
}
