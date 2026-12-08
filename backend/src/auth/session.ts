import type { RequestHandler } from 'express';
import type { Pool } from 'pg';
import { UUID } from '@thormail/shared/uuid';
import { HttpError } from '../http/errors.ts';
import { createSignedToken, readSignedToken } from './signed-token.ts';
import { ALL_PERMISSIONS, type Permission, permissionsOf, type Preset } from '@thormail/shared/permissions';

/** A token lasts a day. The dashboard renews it while it is used. */
const DURATION_SECONDS = 24 * 60 * 60;
/** Renewals end this long after the password, so a stolen token does not live for ever. */
const MAX_SESSION_SECONDS = 30 * 24 * 60 * 60;
const SECOND_STEP_SECONDS = 5 * 60;

/** A role of a workspace. A default role has no name until somebody gives it one: the dashboard translates it. */
export interface RoleRef {
    id: string;
    preset: Preset | null;
    name: string | null;
}

/** What a user can do in one workspace. */
export interface Membership {
    /** Null for the owner of the installation, who is in no workspace and can do everything in all of them. */
    role: RoleRef | null;
    permissions: Permission[];
}

export interface Session {
    userId: string;
    email: string;
    /** Null when the user is in no workspace. */
    workspaceId: string | null;
    /** Null when the user is in no workspace. */
    membership: Membership | null;
    /** The one owner of the installation. Only they do what all the workspaces share, such as installing adapters. */
    isOwner: boolean;
    /** Changes when the user ends their sessions: every token with another number stops working. */
    sessionVersion: number;
    /** When the user gave the password, in seconds. Renewals keep it. */
    signedInAt: number;
}

/** The role of `member`, a row of workspace_members, as `role`. */
export const ROLE_JOIN = 'LEFT JOIN workspace_roles AS role ON role.id = member.role_id';

/** The columns for membershipOf, with the user as `users` and their role in the workspace as `role`. */
export const MEMBERSHIP_COLUMNS = 'users.is_owner AS "isOwner", role.id AS "roleId", role.preset, role.name AS "roleName", role.permissions';

export interface MembershipRow {
    isOwner: boolean;
    roleId: string | null;
    preset: Preset | null;
    roleName: string | null;
    permissions: string[] | null;
}

/** Null when the user is not in the workspace. The owner is always in it. */
export function membershipOf({ isOwner, roleId, preset, roleName, permissions }: MembershipRow): Membership | null {
    if (isOwner) return { role: null, permissions: [...ALL_PERMISSIONS] };
    return roleId ? { role: { id: roleId, preset, name: roleName }, permissions: permissionsOf(permissions ?? []) } : null;
}

declare global {
    namespace Express {
        interface Request {
            user?: Session;
        }
    }
}

/** The sessions of the dashboard. The token says who the user is, and the database says what they can do now. */
export class Sessions {
    readonly #pool: Pool;
    readonly #secret: string;

    constructor({ pool, secret }: { pool: Pool; secret: string }) {
        this.#pool = pool;
        this.#secret = secret;
    }

    /** The token only says who the user is and where. What they can do is read from the database in each request. */
    createToken({ userId, email, workspaceId, sessionVersion, signedInAt = Math.floor(Date.now() / 1000) }:
        Pick<Session, 'userId' | 'email' | 'workspaceId' | 'sessionVersion'> & { signedInAt?: number }): string {
        return createSignedToken({ userId, email, workspaceId, v: sessionVersion, s: signedInAt }, { secret: this.#secret, seconds: DURATION_SECONDS });
    }

    /**
     * A new token for a session that is still valid, so a user who works is not sent out after a day.
     * @throws {HttpError} 401 when the sign-in was more than 30 days ago.
     */
    renew(session: Session): string {
        if (Date.now() / 1000 - session.signedInAt > MAX_SESSION_SECONDS) throw new HttpError(401, 'auth.session_expired');
        return this.createToken(session);
    }

    /**
     * What the user receives between the password and the second step. It is signed with its own key, so it can never be
     * used as a session, and it lasts a few minutes.
     */
    createSecondStepTicket(userId: string, sessionVersion: number): string {
        return createSignedToken({ userId, v: sessionVersion }, { secret: this.#ticketSecret, seconds: SECOND_STEP_SECONDS });
    }

    /** The user, and the number of their sessions when they gave the password: a change of password since then ends the ticket. */
    readSecondStepTicket(ticket: string): { userId: string; sessionVersion: number } | undefined {
        const { userId, v } = readSignedToken(ticket, this.#ticketSecret) ?? {};
        return typeof userId === 'string' && UUID.test(userId) && typeof v === 'number' ? { userId, sessionVersion: v } : undefined;
    }

    get #ticketSecret(): string {
        return `${this.#secret}:second-step`;
    }

    /** Returns undefined if the token is valid but the user lost the access. */
    async read(token: string): Promise<Session | undefined> {
        const claims = this.#verify(token);
        const { rows } = await this.#pool.query<{ email: string } & MembershipRow>(`
            SELECT users.email, ${MEMBERSHIP_COLUMNS}
            FROM users
            LEFT JOIN workspace_members AS member ON member.user_id = users.id AND member.workspace_id = $2
            ${ROLE_JOIN}
            WHERE users.id = $1 AND users.status = 'active'
              AND users.session_version = $3
              AND ($2::uuid IS NULL OR member.user_id IS NOT NULL OR (users.is_owner AND EXISTS (SELECT 1 FROM workspaces WHERE id = $2)))
        `, [claims.userId, claims.workspaceId, claims.sessionVersion]);
        const [row] = rows;
        if (!row) return undefined;
        const { userId, workspaceId, sessionVersion, signedInAt } = claims;
        return { userId, email: row.email, workspaceId, sessionVersion, signedInAt, isOwner: row.isOwner, membership: membershipOf(row) };
    }

    readonly middleware: RequestHandler = async (request, _response, next) => {
        const token = request.get('authorization')?.split(' ')[1];
        if (!token) throw new HttpError(401, 'auth.token_required');
        const session = await this.read(token);
        if (!session) throw new HttpError(401, 'auth.session_expired');
        request.user = session;
        next();
    };

    #verify(token: string): { userId: string; workspaceId: string | null; sessionVersion: number; signedInAt: number } {
        const { userId, workspaceId, v, s, iat } = readSignedToken(token, this.#secret) ?? {};
        if (typeof userId !== 'string' || !UUID.test(userId)) throw new HttpError(401, 'auth.invalid_token');
        // The tokens of older versions have no number.
        const sessionVersion = v === undefined ? 0 : v;
        if (typeof sessionVersion !== 'number' || !Number.isInteger(sessionVersion)) throw new HttpError(401, 'auth.invalid_token');
        // The tokens of older versions do not say when the user signed in: they count from when they were made.
        const signedInAt = typeof s === 'number' ? s : typeof iat === 'number' ? iat : 0;
        if (!workspaceId) return { userId, workspaceId: null, sessionVersion, signedInAt };
        if (typeof workspaceId !== 'string' || !UUID.test(workspaceId)) throw new HttpError(401, 'auth.invalid_token');
        return { userId, workspaceId, sessionVersion, signedInAt };
    }
}
