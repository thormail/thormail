import type { Permission } from '@thormail/shared/permissions';
import type { Pool } from 'pg';
import { MEMBERSHIP_COLUMNS, membershipOf, type MembershipRow, type RoleRef, ROLE_JOIN } from './session.ts';

/** The user as the dashboard reads it, with what they can do in the current workspace. */
export interface PublicUser {
    id: string;
    email: string;
    firstName: string | null;
    birthday: Date | null;
    bio: string | null;
    tagline: string | null;
    workspaceId: string | null;
    workspaceName: string | null;
    /** Null for the owner, and when the user is in no workspace. */
    role: RoleRef | null;
    permissions: Permission[];
    isOwner: boolean;
}

/**
 * The columns for toPublicUser: the user as `users`, the workspace as `workspaces`, and the role in it as `role`.
 * The workspace is null when the user is in none.
 */
export const PUBLIC_USER_COLUMNS = `
    users.id, users.email, users.first_name, users.birthday, users.bio, users.tagline,
    workspaces.id AS workspace_id, workspaces.name AS workspace_name, ${MEMBERSHIP_COLUMNS}
`;

export interface PublicUserRow extends MembershipRow {
    id: string;
    email: string;
    first_name: string | null;
    birthday: Date | null;
    bio: string | null;
    tagline: string | null;
    workspace_id: string | null;
    workspace_name: string | null;
}

export function toPublicUser(row: PublicUserRow): PublicUser {
    const membership = row.workspace_id ? membershipOf(row) : null;
    return {
        id: row.id,
        email: row.email,
        firstName: row.first_name,
        birthday: row.birthday,
        bio: row.bio,
        tagline: row.tagline,
        workspaceId: row.workspace_id,
        workspaceName: row.workspace_name,
        role: membership?.role ?? null,
        permissions: membership?.permissions ?? [],
        isOwner: row.isOwner
    };
}

/** The user of a session, in its workspace. */
export async function readPublicUser(pool: Pool, userId: string, workspaceId: string | null): Promise<PublicUser | undefined> {
    const { rows: [row] } = await pool.query<PublicUserRow>(`
        SELECT ${PUBLIC_USER_COLUMNS}
        FROM users
        LEFT JOIN workspace_members AS member ON member.user_id = users.id AND member.workspace_id = $2
        LEFT JOIN workspaces ON workspaces.id = $2 AND (member.user_id IS NOT NULL OR users.is_owner)
        ${ROLE_JOIN}
        WHERE users.id = $1
    `, [userId, workspaceId]);
    return row && toPublicUser(row);
}
