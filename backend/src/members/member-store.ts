import { randomBytes } from 'node:crypto';
import type { Logger } from '@thormail/shared/logger';
import type { Pool, PoolClient } from 'pg';
import { hashPassword } from '../auth/password.ts';
import { assertCanGrant, type Grantor, lockMembers, type RoleStore } from '../roles/role-store.ts';
import { resetSignInMethods } from '../sign-in/reset.ts';
import { HttpError } from '../http/errors.ts';
import { escapeHtml } from '../lib/html.ts';
import { inTransaction } from '../lib/transaction.ts';
import type { SystemEmail } from '../messages/system-email.ts';

/** `inactive`: in no workspace, until somebody adds them again. `suspended`: blocked on purpose. */
export type UserStatus = 'active' | 'suspended' | 'inactive';

interface Member {
    id: string;
    email: string;
    first_name: string | null;
    birthday: Date | null;
    bio: string | null;
    tagline: string | null;
    status: UserStatus;
    created_at: Date;
    roleId: string;
    /** When the person entered this workspace. */
    joined_at: Date;
}

interface MemberChange {
    roleId?: string | undefined;
    status?: UserStatus | undefined;
}

/** Who makes the request, in the workspace where they are now, with what their role lets them do there. */
export interface Caller extends Grantor {
    userId: string;
    isOwner: boolean;
}

const MEMBERS = `
    SELECT users.id, users.email, users.first_name, users.birthday, users.bio, users.tagline, users.status, users.created_at,
           member.role_id AS "roleId", member.joined_at
    FROM users JOIN workspace_members AS member ON member.user_id = users.id
    WHERE member.workspace_id = $1 AND NOT users.is_owner
`;

const welcome = (workspaceName: string, isNew: boolean) => `
    <h2>Welcome to ThorMail</h2>
    <p>You are now a member of the workspace <strong>${escapeHtml(workspaceName)}</strong>.</p>
    ${isNew ? '<p>To choose your password, open the dashboard and use "Forgot password" with this email address.</p>' : ''}
`;

/** The people of each workspace. Their account is one for the whole installation. */
export class MemberStore {
    readonly #pool: Pool;
    readonly #systemEmail: SystemEmail;
    readonly #logger: Logger;
    readonly #roles: RoleStore;

    constructor({ pool, systemEmail, logger, roles }: { pool: Pool; systemEmail: SystemEmail; logger: Logger; roles: RoleStore }) {
        this.#pool = pool;
        this.#systemEmail = systemEmail;
        this.#logger = logger;
        this.#roles = roles;
    }

    async list(workspaceId: string): Promise<Member[]> {
        return (await this.#pool.query<Member>(`${MEMBERS} ORDER BY users.created_at DESC`, [workspaceId])).rows;
    }

    /** A member, with the workspaces that the person who asks also has. The owner has them all. */
    async find({ workspaceId, userId: currentUserId, isOwner }: Caller, userId: string) {
        const { rows: [member] } = await this.#pool.query<Member>(`${MEMBERS} AND users.id = $2`, [workspaceId, userId]);
        if (!member) throw new HttpError(404, 'User not found');
        const { rows: workspaces } = await this.#pool.query<{ id: string; name: string; preset: string | null; roleName: string | null; joined_at: Date }>(`
            SELECT workspaces.id, workspaces.name, role.preset, role.name AS "roleName", member.joined_at
            FROM workspaces
            JOIN workspace_members AS member ON member.workspace_id = workspaces.id
            JOIN workspace_roles AS role ON role.id = member.role_id
            WHERE member.user_id = $1 AND ($3 OR member.workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = $2))
            ORDER BY member.joined_at DESC
        `, [userId, currentUserId, isOwner]);
        return { ...member, workspaces };
    }

    /**
     * Adds a person, and creates their account if it does not exist. No password is sent: they choose it.
     * The owner is already in every workspace, so for them nothing changes, with the same answer as for anybody.
     */
    async add(caller: Caller, { email, roleId }: { email: string; roleId: string }): Promise<void> {
        const { workspaceId } = caller;
        const unusablePassword = await hashPassword(randomBytes(32).toString('base64'));
        const added = await inTransaction(this.#pool, async client => {
            await lockMembers(client);
            assertCanGrant(caller, (await this.#roles.find(workspaceId, roleId, client)).permissions);
            const created = await client.query<{ id: string }>(
                'INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id', [email, unusablePassword]
            );
            // A person who was removed from their last workspace comes back. One that somebody blocked stays blocked.
            const { rows: [user] } = created.rowCount ? created : await client.query<{ id: string }>(`
                UPDATE users SET status = CASE status WHEN 'inactive' THEN 'active' ELSE status END
                WHERE email = $1 AND NOT is_owner
                RETURNING id
            `, [email]);
            if (!user) return undefined;
            const inserted = await client.query(
                'INSERT INTO workspace_members (workspace_id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [workspaceId, user.id, roleId]
            );
            if (!inserted.rowCount) throw new HttpError(400, 'members.already_added');
            const { rows: [workspace] } = await client.query<{ name: string }>('SELECT name FROM workspaces WHERE id = $1', [workspaceId]);
            return { isNew: created.rowCount === 1, workspaceName: workspace?.name ?? '' };
        });
        if (!added) return;
        this.#systemEmail.send({ to: email, subject: 'Welcome to ThorMail', html: welcome(added.workspaceName, added.isNew) })
            .catch((error: unknown) => this.#logger.error('Welcome email not sent', { error }));
    }

    /**
     * The role is for this workspace, and the status for the whole installation. Nobody changes a person whose role can do
     * more than their own, or gives a role with permissions that they do not have. Blocking or unblocking needs to manage
     * the people of every workspace of the person, with a role there that can do at least as much as theirs.
     */
    async update(caller: Caller, userId: string, { roleId, status }: MemberChange): Promise<void> {
        await this.#change(caller, userId, async client => {
            if (status && !await this.#managesEverywhere(client, caller, userId)) throw new HttpError(403, 'members.cannot_block');
            if (roleId) {
                assertCanGrant(caller, (await this.#roles.find(caller.workspaceId, roleId, client)).permissions);
                await client.query('UPDATE workspace_members SET role_id = $3 WHERE workspace_id = $1 AND user_id = $2', [caller.workspaceId, userId, roleId]);
            }
            if (status) await client.query('UPDATE users SET status = $2, updated_at = NOW() WHERE id = $1', [userId, status]);
        });
    }

    /** A person without workspaces cannot enter until somebody adds them again. */
    async remove(caller: Caller, userId: string): Promise<void> {
        await this.#change(caller, userId, async client => {
            await client.query('DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [caller.workspaceId, userId]);
            await client.query(`
                UPDATE users SET status = 'inactive', updated_at = NOW()
                WHERE id = $1 AND status = 'active' AND NOT EXISTS (SELECT 1 FROM workspace_members WHERE user_id = $1)
            `, [userId]);
        });
    }

    /**
     * For somebody who lost their phone or their passkeys: they sign in with the password again, and set them up again.
     * Their open sessions end. Only the owner of the installation does it, because it removes the protection of an account.
     */
    async resetSignInMethods(userId: string): Promise<void> {
        await inTransaction(this.#pool, async client => {
            const { rowCount } = await client.query('SELECT 1 FROM users WHERE id = $1 AND NOT is_owner', [userId]);
            if (!rowCount) throw new HttpError(404, 'User not found');
            await resetSignInMethods(client, userId);
            this.#logger.info('Sign-in methods removed by the owner', { userId });
        });
    }

    async #managesEverywhere(client: PoolClient, { userId: currentUserId, isOwner }: Caller, userId: string): Promise<boolean> {
        if (isOwner) return true;
        const { rowCount } = await client.query(`
            SELECT 1
            FROM workspace_members AS member JOIN workspace_roles AS theirs ON theirs.id = member.role_id
            WHERE member.user_id = $2 AND NOT EXISTS (
                SELECT 1 FROM workspace_members AS own JOIN workspace_roles AS mine ON mine.id = own.role_id
                WHERE own.workspace_id = member.workspace_id AND own.user_id = $1
                  AND 'users.edit' = ANY (mine.permissions) AND mine.permissions @> theirs.permissions
            )
        `, [currentUserId, userId]);
        return rowCount === 0;
    }

    /**
     * Changes a member of the current workspace, whose role can do no more than the caller's. The owner of the installation
     * is in no workspace, so nobody changes them here. One change at a time, so two people cannot change each other at once.
     */
    async #change(caller: Caller, userId: string, apply: (client: PoolClient) => Promise<void>): Promise<void> {
        await inTransaction(this.#pool, async client => {
            await lockMembers(client);
            const { rows: [member] } = await client.query<{ roleId: string }>(
                'SELECT role_id AS "roleId" FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [caller.workspaceId, userId]
            );
            if (!member) throw new HttpError(404, 'User not found');
            assertCanGrant(caller, (await this.#roles.find(caller.workspaceId, member.roleId, client)).permissions);
            await apply(client);
        });
    }
}
