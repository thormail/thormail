import { Router } from 'express';
import { readObject, readText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { requireOwner, requirePermission } from '../http/roles.ts';
import type { SuppressionList } from './suppression-list.ts';

function readIdentifier(body: unknown): string {
    const identifier = readText(readObject(body), 'identifier')?.trim();
    if (!identifier) throw new HttpError(400, 'Identifier is required');
    return identifier;
}

/** The list is the same for all the workspaces. Who changes it does it for all of them. */
export function createSuppressionRoutes(list: SuppressionList): Router {
    const router = Router();

    router.get('/stats', requirePermission('suppression.view'), async (_request, response) => {
        const [totalCount, days] = await Promise.all([list.count(), list.days()]);
        response.json({ totalCount, days });
    });
    router.post('/check', requirePermission('suppression.view'), async (request, response) => {
        response.json({ suppressed: await list.has(readIdentifier(request.body)) });
    });
    router.post('/', requireOwner, async (request, response) => {
        await list.add(readIdentifier(request.body));
        response.json({ success: true, message: 'Added to suppression list' });
    });
    router.delete('/', requireOwner, async (request, response) => {
        await list.remove(readIdentifier(request.body));
        response.json({ success: true, message: 'Removed from suppression list' });
    });
    return router;
}
