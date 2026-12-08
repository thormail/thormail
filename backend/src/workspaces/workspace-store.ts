import { randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { MEMBERSHIP_COLUMNS, type Membership, membershipOf, type MembershipRow, ROLE_JOIN } from '../auth/session.ts';
import { HttpError } from '../http/errors.ts';
import { inTransaction } from '../lib/transaction.ts';
import { createDefaultRoles } from '../roles/role-store.ts';

export interface Workspace {
    id: string;
    name: string;
    membership: Membership;
}

type Row = MembershipRow & { id: string; name: string; apiKey: string };

const toWorkspace = ({ id, name, ...role }: Row): Workspace => ({ id, name, membership: membershipOf(role)! });

/** The workspaces of a user with their role in each one. The owner is in all of them. */
const VISIBLE = `
    FROM workspaces
    JOIN users ON users.id = $1
    LEFT JOIN workspace_members AS member ON member.workspace_id = workspaces.id AND member.user_id = users.id
    ${ROLE_JOIN}
    WHERE (users.is_owner OR member.user_id IS NOT NULL)
`;

const createApiKey = () => randomBytes(24).toString('hex');

/** A workspace with its default roles. Nobody is in it yet: the owner is in all of them. */
export async function createWorkspace(client: PoolClient, name: string): Promise<{ id: string; name: string }> {
    const { rows: [workspace] } = await client.query<{ id: string; name: string }>(
        'INSERT INTO workspaces (name, api_key) VALUES ($1, $2) RETURNING id, name', [name, createApiKey()]
    );
    await createDefaultRoles(client, workspace!.id);
    return workspace!;
}

/** The workspaces, always from the point of view of a user: one of their members, or the owner. */
export class WorkspaceStore {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    async list(userId: string): Promise<Workspace[]> {
        const { rows } = await this.#pool.query<Row>(`
            SELECT workspaces.id, workspaces.name, ${MEMBERSHIP_COLUMNS} ${VISIBLE}
            ORDER BY workspaces.name
        `, [userId]);
        return rows.map(toWorkspace);
    }

    /** Returns undefined if it does not exist or the user is not a member. Both cases look the same from outside. */
    async find(userId: string, workspaceId: string): Promise<Workspace & { apiKey: string } | undefined> {
        const { rows: [row] } = await this.#pool.query<Row>(`
            SELECT workspaces.id, workspaces.name, workspaces.api_key AS "apiKey", ${MEMBERSHIP_COLUMNS} ${VISIBLE}
            AND workspaces.id = $2
        `, [userId, workspaceId]);
        return row && { ...toWorkspace(row), apiKey: row.apiKey };
    }

    async create(name: string): Promise<{ id: string; name: string }> {
        return await inTransaction(this.#pool, client => createWorkspace(client, name));
    }

    async rename(workspaceId: string, name: string): Promise<void> {
        await this.#pool.query('UPDATE workspaces SET name = $2 WHERE id = $1', [workspaceId, name]);
    }

    /** The previous key stops working at once. */
    async replaceApiKey(workspaceId: string): Promise<string> {
        const apiKey = createApiKey();
        await this.#pool.query('UPDATE workspaces SET api_key = $2 WHERE id = $1', [workspaceId, apiKey]);
        return apiKey;
    }

    /** Deletes everything in it. The installation always keeps one workspace. */
    async delete(workspaceId: string): Promise<void> {
        const rowCount = await inTransaction(this.#pool, async client => {
            // Two deletes at the same time must not both see the other workspace.
            await client.query("SELECT pg_advisory_xact_lock(hashtext('thormail:workspaces'))");
            return (await client.query(
                'DELETE FROM workspaces WHERE id = $1 AND EXISTS (SELECT 1 FROM workspaces AS other WHERE other.id <> $1)', [workspaceId]
            )).rowCount;
        });
        if (!rowCount) throw new HttpError(400, 'workspaces.last');
    }
}
