import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Pool } from 'pg';
import { UUID } from '@thormail/shared/uuid';
import { HttpError } from '../http/errors.ts';
import { TtlCache } from '../lib/ttl-cache.ts';

/** Checks the workspace and the key of an application. Call refresh() when a workspace changes. */
export class ApiKeyCheck {
    readonly #keys: TtlCache<Buffer>;

    constructor(pool: Pool) {
        this.#keys = new TtlCache({
            load: async workspaceId => {
                const { rows } = await pool.query<{ api_key: string }>('SELECT api_key FROM workspaces WHERE id = $1', [workspaceId]);
                return rows[0] && Buffer.from(rows[0].api_key);
            }
        });
    }

    refresh(workspaceId: string): void {
        this.#keys.delete(workspaceId);
    }

    /** Leaves the workspace ID in `response.locals.workspaceId`. */
    readonly middleware: RequestHandler = async (request, response, next) => {
        const workspaceId = request.get('x-workspace-id')?.toLowerCase();
        const key = request.get('x-api-key');
        if (!workspaceId || !key) throw new HttpError(401, 'Missing authentication headers');

        const expected = UUID.test(workspaceId) ? await this.#keys.get(workspaceId) : undefined;
        const given = Buffer.from(key);
        if (expected?.length !== given.length || !timingSafeEqual(expected, given)) throw new HttpError(401, 'Invalid credentials');
        response.locals.workspaceId = workspaceId;
        next();
    };
}
