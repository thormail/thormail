import type { Pool } from 'pg';
import type { Counters } from './counters.ts';
import { HttpError } from '../http/errors.ts';
import { type PublicUser, readPublicUser } from './public-user.ts';
import { hashPassword, isPassword } from './password.ts';
import type { Session } from './session.ts';

const CONFIRM_FAILURES = 5;
const CONFIRM_WINDOW_SECONDS = 15 * 60;

interface Profile {
    firstName: string | null;
    birthday: string | null;
    bio: string | null;
    tagline: string | null;
}

/** What users change in their own account. */
export class Account {
    readonly #pool: Pool;
    readonly #counters: Counters;

    constructor({ pool, counters }: { pool: Pool; counters: Counters }) {
        this.#pool = pool;
        this.#counters = counters;
    }

    /** Ends every open session, also the current one, and returns the number of the new sessions. */
    async changePassword(userId: string, { currentPassword, newPassword }: { currentPassword: string; newPassword: string }): Promise<number> {
        await this.confirmPassword(userId, currentPassword);
        const { rows: [user] } = await this.#pool.query<{ version: number }>(
            'UPDATE users SET password_hash = $2, session_version = session_version + 1, updated_at = NOW() WHERE id = $1 RETURNING session_version AS version',
            [userId, await hashPassword(newPassword)]
        );
        return user!.version;
    }

    /**
     * For a change that a stolen open session must not make. A few wrong passwords lock it for a while, from any address.
     * @throws {HttpError} 400 'auth.invalid_current_password', 429 'auth.account_locked'.
     */
    async confirmPassword(userId: string, password: string): Promise<void> {
        const key = `confirm-password:${userId}`;
        const attempt = await this.#counters.increment(key, CONFIRM_WINDOW_SECONDS);
        if (attempt.count > CONFIRM_FAILURES) throw new HttpError(429, 'auth.account_locked', { remaining: Math.ceil(attempt.secondsLeft / 60) });
        const { rows } = await this.#pool.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [userId]);
        // Not 401: the dashboard closes the session with it.
        if (!await isPassword(password, rows[0]?.password_hash)) throw new HttpError(400, 'auth.invalid_current_password');
        await this.#counters.reset(key);
    }

    /**
     * Ends every open session of the user, also the current one, and returns the number of the new sessions:
     * the caller gives a new one to the device that asked.
     */
    async endSessions(userId: string): Promise<number> {
        const { rows: [user] } = await this.#pool.query<{ version: number }>(
            'UPDATE users SET session_version = session_version + 1, updated_at = NOW() WHERE id = $1 RETURNING session_version AS version', [userId]
        );
        return user!.version;
    }

    async updateProfile({ userId, workspaceId }: Session, { firstName, birthday, bio, tagline }: Profile): Promise<PublicUser> {
        await this.#pool.query(
            'UPDATE users SET first_name = $2, birthday = $3, bio = $4, tagline = $5, updated_at = NOW() WHERE id = $1',
            [userId, firstName, birthday, bio, tagline]
        );
        return (await this.me({ userId, workspaceId }))!;
    }

    /** The user of the session, with what they can do now: a role can change while the session is open. */
    async me({ userId, workspaceId }: Pick<Session, 'userId' | 'workspaceId'>): Promise<PublicUser | undefined> {
        return await readPublicUser(this.#pool, userId, workspaceId);
    }
}
