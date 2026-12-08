import { type Permission, permissionsOf, PRESET_PERMISSIONS, PRESETS, type Preset } from '@thormail/shared/permissions';
import type { Pool, PoolClient } from 'pg';
import { HttpError } from '../http/errors.ts';
import { inTransaction } from '../lib/transaction.ts';

/** A role as the dashboard reads it. A default role has no name: the dashboard shows it in the language of the user. */
export interface Role {
    id: string;
    preset: Preset | null;
    name: string | null;
    permissions: Permission[];
    members: number;
}

export interface RoleChange {
    /** Null keeps the translated name of a default role. A role that the workspace created needs one. */
    name: string | null;
    permissions: Permission[];
}

/** Who makes the change, with what they can do in the workspace. */
export interface Grantor {
    workspaceId: string;
    permissions: readonly Permission[];
}

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';

const databaseCode = (error: unknown): unknown => typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

/** Changes of roles and of people wait for each other, so no check works with something that is changing. */
export const lockMembers = async (client: PoolClient): Promise<void> => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('thormail:members'))");
};

/** Creates the default roles of a new workspace. */
export async function createDefaultRoles(client: PoolClient, workspaceId: string): Promise<void> {
    for (const preset of PRESETS) {
        await client.query('INSERT INTO workspace_roles (workspace_id, preset, permissions) VALUES ($1, $2, $3)', [workspaceId, preset, PRESET_PERMISSIONS[preset]]);
    }
}

/**
 * Nobody gives a permission that they do not have, or takes away one, so no role can grow beyond its creator.
 * @throws {HttpError} 403 'roles.not_yours' with the permissions that are missing.
 */
export function assertCanGrant(grantor: Grantor, permissions: readonly Permission[]): void {
    const missing = permissions.filter(permission => !grantor.permissions.includes(permission));
    if (missing.length) throw new HttpError(403, 'roles.not_yours', { code: 'forbidden', permissions: missing });
}

/** The roles of each workspace. */
export class RoleStore {
    readonly #pool: Pool;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    async list(workspaceId: string): Promise<Role[]> {
        const { rows } = await this.#pool.query<Omit<Role, 'permissions'> & { permissions: string[] }>(`
            SELECT role.id, role.preset, role.name, role.permissions,
                   (SELECT count(*)::int FROM workspace_members AS member WHERE member.role_id = role.id) AS members
            FROM workspace_roles AS role
            WHERE role.workspace_id = $1
            ORDER BY array_position($2::text[], role.preset), role.name
        `, [workspaceId, PRESETS]);
        return rows.map(role => ({ ...role, permissions: permissionsOf(role.permissions) }));
    }

    /** One role of the workspace. @throws {HttpError} 404 if the workspace does not have it. */
    async find(workspaceId: string, roleId: string, client: Pool | PoolClient = this.#pool): Promise<Omit<Role, 'members'>> {
        const { rows: [role] } = await client.query<Omit<Role, 'permissions' | 'members'> & { permissions: string[] }>(
            'SELECT id, preset, name, permissions FROM workspace_roles WHERE workspace_id = $1 AND id = $2', [workspaceId, roleId]
        );
        if (!role) throw new HttpError(404, 'roles.not_found');
        return { ...role, permissions: permissionsOf(role.permissions) };
    }

    async create(grantor: Grantor, { name, permissions }: RoleChange): Promise<{ id: string }> {
        if (!name) throw new HttpError(400, 'roles.name_required');
        assertCanGrant(grantor, permissions);
        const { rows: [role] } = await this.#write(() => this.#pool.query<{ id: string }>(
            'INSERT INTO workspace_roles (workspace_id, name, permissions) VALUES ($1, $2, $3) RETURNING id',
            [grantor.workspaceId, name, permissions]
        ));
        return role!;
    }

    /**
     * A default role can get another name, or keep the translated one.
     * @throws {HttpError} 400 'roles.name_required', 403 'roles.not_yours', 404, 409 'roles.name_taken'.
     */
    async update(grantor: Grantor, roleId: string, { name, permissions }: RoleChange): Promise<void> {
        await inTransaction(this.#pool, async client => {
            await lockMembers(client);
            const role = await this.find(grantor.workspaceId, roleId, client);
            if (!name && !role.preset) throw new HttpError(400, 'roles.name_required');
            const added = permissions.filter(permission => !role.permissions.includes(permission));
            const removed = role.permissions.filter(permission => !permissions.includes(permission));
            assertCanGrant(grantor, [...added, ...removed]);
            await this.#write(() => client.query(
                'UPDATE workspace_roles SET name = $3, permissions = $4 WHERE workspace_id = $1 AND id = $2',
                [grantor.workspaceId, roleId, name, permissions]
            ));
        });
    }

    /** @throws {HttpError} 403 'roles.not_yours', 404, 409 'roles.in_use' while a person has it. */
    async delete(grantor: Grantor, roleId: string): Promise<void> {
        await inTransaction(this.#pool, async client => {
            await lockMembers(client);
            const role = await this.find(grantor.workspaceId, roleId, client);
            assertCanGrant(grantor, role.permissions);
            // The key of workspace_members refuses it while somebody has the role, also if they get it at this moment.
            await client.query('DELETE FROM workspace_roles WHERE workspace_id = $1 AND id = $2', [grantor.workspaceId, roleId])
                .catch((error: unknown) => {
                    throw databaseCode(error) === FOREIGN_KEY_VIOLATION ? new HttpError(409, 'roles.in_use') : error;
                });
        });
    }

    async #write<Result>(work: () => Promise<Result>): Promise<Result> {
        try {
            return await work();
        } catch (error) {
            throw databaseCode(error) === UNIQUE_VIOLATION ? new HttpError(409, 'roles.name_taken') : error;
        }
    }
}
