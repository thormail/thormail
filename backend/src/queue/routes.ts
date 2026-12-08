import { type Request, Router } from 'express';
import type { ConfiguredAdapters } from '../adapters/configured-adapters.ts';
import { HttpError } from '../http/errors.ts';
import { readCount, readRange } from '../http/range.ts';
import { requireAnyPermission, requirePermission, workspaceSession } from '../http/roles.ts';
import type { DailyCounts } from '../statistics/daily-counts.ts';
import { ofQueue } from '../statistics/reports.ts';
import type { WorkerList } from '../workers/worker-list.ts';
import type { JobBoard } from './job-board.ts';

const MAX_PAGE = 100_000;

function readJob(request: Request): { workspaceId: string; jobId: string } {
    const { id } = request.params;
    if (typeof id !== 'string' || !/^\d{1,18}$/.test(id)) throw new HttpError(404, 'Job not found');
    return { workspaceId: workspaceSession(request).workspaceId, jobId: id };
}

/** The queue of the current workspace. */
export function createQueueRoutes({ jobs, counts, workers, adapters }: {
    jobs: JobBoard;
    counts: DailyCounts;
    workers: WorkerList;
    adapters: ConfiguredAdapters;
}): Router {
    const router = Router();

    // The home shows the same numbers as the queue.
    const readers = requireAnyPermission('queue.view', 'home.view');
    router.get('/stats', readers, async (request, response) => {
        const { range, daysBefore } = readRange(request, '24h');
        response.json({ ...ofQueue(await counts.list(workspaceSession(request).workspaceId, daysBefore)), range });
    });
    router.get('/workers', requireAnyPermission('workers.view', 'home.view'), async (_request, response) => {
        response.json(await workers.list());
    });
    router.get('/adapters-status', readers, async (request, response) => {
        response.json(await adapters.status(workspaceSession(request).workspaceId));
    });

    router.get('/jobs', readers, async (request, response) => {
        const { status, search } = request.query;
        const page = readCount(request, 'page', { defaultValue: 1, max: MAX_PAGE });
        const limit = readCount(request, 'limit', { defaultValue: 20, max: 100 });
        const { jobs: list, total, isLimited } = await jobs.list(workspaceSession(request).workspaceId, {
            daysBefore: readRange(request, 'today').daysBefore,
            statuses: typeof status === 'string' && status && status !== 'all' ? status.split(',') : [],
            search: typeof search === 'string' ? search.trim() : undefined,
            page,
            limit
        });
        response.json({ jobs: list, pagination: { page, limit, totalItems: total, totalPages: Math.ceil(total / limit), isLimited } });
    });
    router.get('/jobs/:id/content', readers, async (request, response) => {
        const { workspaceId, jobId } = readJob(request);
        response.json(await jobs.content(workspaceId, jobId));
    });
    router.get('/jobs/:id/logs', readers, async (request, response) => {
        const { workspaceId, jobId } = readJob(request);
        response.json(await jobs.history(workspaceId, jobId));
    });
    router.post('/jobs/:id/retry', requirePermission('queue.edit'), async (request, response) => {
        const { workspaceId, jobId } = readJob(request);
        response.json(await jobs.retry(workspaceId, jobId));
    });
    router.post('/jobs/:id/release', requirePermission('queue.edit'), async (request, response) => {
        const { workspaceId, jobId } = readJob(request);
        await jobs.release(workspaceId, jobId);
        response.json({ message: 'Job released successfully', id: jobId });
    });
    router.post('/jobs/:id/discard', requirePermission('queue.edit'), async (request, response) => {
        const { workspaceId, jobId } = readJob(request);
        await jobs.discard(workspaceId, jobId);
        response.json({ message: 'Job discarded successfully', id: jobId });
    });
    // Emptying the queue also drops the messages of the others, such as their password codes.
    router.post('/clear', requirePermission('queue.delete'), async (request, response) => {
        response.json(await jobs.discardPending(workspaceSession(request).workspaceId));
    });
    return router;
}
