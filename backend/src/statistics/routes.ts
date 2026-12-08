import { type Request, Router } from 'express';
import { HttpError } from '../http/errors.ts';
import { readCount, readRange } from '../http/range.ts';
import { requirePermission, workspaceSession } from '../http/roles.ts';
import type { JobBoard } from '../queue/job-board.ts';
import type { ActivityReports } from './activity-reports.ts';
import type { DailyCount, DailyCounts } from './daily-counts.ts';
import { byAdapter, byDay, ofCapacity, ofHealth, ofToday, ofWorkload } from './reports.ts';

/** The longest range of the reports that have no range of their own. */
const MONTH_DAYS = 30;

/** The numbers of the main screen, always for the current workspace. */
export function createStatisticsRoutes({ counts, activity, jobs }: {
    counts: DailyCounts;
    activity: ActivityReports;
    jobs: JobBoard;
}): Router {
    const router = Router();
    router.use(requirePermission('home.view'));

    /** All the reports use the same rows, so the database is asked once. The messages for a later day are not part of any. */
    const read = async (request: Request, daysBefore = MONTH_DAYS - 1): Promise<DailyCount[]> =>
        (await counts.list(workspaceSession(request).workspaceId, Math.max(daysBefore, MONTH_DAYS - 1))).filter(({ daysAgo }) => daysAgo >= 0 && daysAgo <= daysBefore);

    const reports = { today: ofToday, workload: ofWorkload, health: ofHealth, capacity: ofCapacity };
    for (const [name, report] of Object.entries(reports)) {
        router.get(`/${name}`, async (request, response) => {
            response.json({ stats: report(await read(request)) });
        });
    }
    router.get('/hours', async (request, response) => {
        response.json({ stats: await activity.byHour(workspaceSession(request).workspaceId) });
    });
    router.get('/problems', async (request, response) => {
        response.json({ stats: await activity.problems(workspaceSession(request).workspaceId) });
    });
    router.get('/trends', async (request, response) => {
        const { adapter } = request.query;
        const days = await read(request, readRange(request, '24h').daysBefore);
        response.json({ stats: byDay(adapter === undefined ? days : days.filter(count => count.adapter === adapter)) });
    });
    router.get('/providers/summary', async (request, response) => {
        response.json({ stats: byAdapter(await read(request, readRange(request, '24h').daysBefore)) });
    });
    router.get('/recent-activity', async (request, response) => {
        const { jobs: recent } = await jobs.list(workspaceSession(request).workspaceId, {
            daysBefore: readRange(request, '24h').daysBefore, page: 1, limit: readCount(request, 'limit', { defaultValue: 5, max: 100 }), statuses: []
        });
        response.json({ stats: recent });
    });
    router.get('/worker-logs', async (request, response) => {
        const { since } = request.query;
        const after = typeof since === 'string' && since ? new Date(since) : undefined;
        if (after && Number.isNaN(after.getTime())) throw new HttpError(400, '"since" is not a valid date');
        response.json({
            logs: await jobs.todayHistory(workspaceSession(request).workspaceId, { after, limit: readCount(request, 'limit', { defaultValue: 50, max: 500 }) })
        });
    });
    return router;
}
