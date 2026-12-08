import type { Pool } from 'pg';
import { HttpError } from '../http/errors.ts';
import type { TwoStep } from '../sign-in/two-step.ts';
import type { Counters } from './counters.ts';
import { isPassword } from './password.ts';
import { PUBLIC_USER_COLUMNS, type PublicUser, type PublicUserRow, toPublicUser } from './public-user.ts';
import { ROLE_JOIN, type Sessions } from './session.ts';

const FAILURES_WINDOW_SECONDS = 60 * 60;
const DEFAULT_MAX_FAILURES = 5;
const DEFAULT_LOCK_MINUTES = 30;

export const failuresKey = (email: string) => `login:${email.toLowerCase()}`;

interface UserRow extends PublicUserRow {
    password_hash: string;
    status: string;
    two_step_on: boolean;
    session_version: number;
}

/** A session, or the ticket for the second step when the user turned it on. */
export type Opened = { token: string; user: PublicUser } | { twoStep: true; ticket: string };

const SECOND_STEP_FAILURES = 5;
const SECOND_STEP_WINDOW_SECONDS = 15 * 60;

function assertCanEnter({ status }: UserRow): void {
    if (status === 'inactive') throw new HttpError(403, 'auth.account_inactive');
    if (status !== 'active') throw new HttpError(403, 'auth.account_suspended');
}

export class Login {
    readonly #pool: Pool;
    readonly #counters: Counters;
    readonly #sessions: Sessions;
    readonly #twoStep: TwoStep;

    constructor({ pool, counters, sessions, twoStep }: { pool: Pool; counters: Counters; sessions: Sessions; twoStep: TwoStep }) {
        this.#pool = pool;
        this.#counters = counters;
        this.#sessions = sessions;
        this.#twoStep = twoStep;
    }

    /**
     * Opens a session in the first workspace of the user, or asks for the second step if the user turned it on.
     * Too many failures lock the account for a while.
     */
    async open(email: string, password: string): Promise<Opened> {
        const limits = await this.#readLimits();
        // Counted before the check, so simultaneous attempts cannot pass the limit.
        const attempt = await this.#counters.increment(failuresKey(email), FAILURES_WINDOW_SECONDS);
        if (attempt.count > limits.maxFailures) {
            throw new HttpError(429, 'auth.account_locked', { remaining: Math.ceil(attempt.secondsLeft / 60) });
        }

        const user = await this.#find('email', email);
        if (!await isPassword(password, user?.password_hash) || !user) {
            if (attempt.count < limits.maxFailures) throw new HttpError(401, 'auth.invalid_credentials');
            await this.#counters.extend(failuresKey(email), limits.lockMinutes * 60);
            throw new HttpError(429, 'auth.account_locked_limit', { minutes: limits.lockMinutes });
        }
        await this.#counters.reset(failuresKey(email));
        assertCanEnter(user);
        return user.two_step_on ? { twoStep: true, ticket: this.#sessions.createSecondStepTicket(user.id, user.session_version) } : this.#session(user);
    }

    /** The second step, with a code of the app or a recovery code. A few wrong codes lock it for a while. */
    async finishTwoStep(ticket: string, code: string): Promise<Opened> {
        const { userId, sessionVersion } = this.#sessions.readSecondStepTicket(ticket) ?? {};
        if (!userId) throw new HttpError(401, 'two_step.expired');
        const key = `two-step:${userId}`;
        const attempt = await this.#counters.increment(key, SECOND_STEP_WINDOW_SECONDS);
        if (attempt.count > SECOND_STEP_FAILURES) throw new HttpError(429, 'auth.account_locked', { remaining: Math.ceil(attempt.secondsLeft / 60) });
        if (!await this.#twoStep.check(userId, code)) throw new HttpError(401, 'two_step.wrong_code');
        await this.#counters.reset(key);
        return await this.openFor(userId, sessionVersion);
    }

    /**
     * A session for a user who proved who they are in another way, such as a passkey.
     * @param sessionVersion The number of their sessions when the proof started, if it must still be the same.
     */
    async openFor(userId: string, sessionVersion?: number): Promise<Opened> {
        const user = await this.#find('id', userId);
        if (!user) throw new HttpError(401, 'auth.invalid_credentials');
        if (sessionVersion !== undefined && sessionVersion !== user.session_version) throw new HttpError(401, 'two_step.expired');
        assertCanEnter(user);
        return this.#session(user);
    }

    #session(user: UserRow): Opened {
        const token = this.#sessions.createToken({ userId: user.id, email: user.email, workspaceId: user.workspace_id, sessionVersion: user.session_version });
        return { token, user: toPublicUser(user) };
    }

    async #find(by: 'email' | 'id', value: string): Promise<UserRow | undefined> {
        const { rows } = await this.#pool.query<UserRow>(`
            SELECT ${PUBLIC_USER_COLUMNS}, users.password_hash, users.status, users.two_step_since IS NOT NULL AS two_step_on, users.session_version
            FROM users
            -- The first workspace of the user. The owner is in none, and starts in the oldest one.
            LEFT JOIN LATERAL (
                (SELECT workspace_id, role_id FROM workspace_members WHERE user_id = users.id ORDER BY joined_at LIMIT 1)
                UNION ALL
                (SELECT id, NULL FROM workspaces WHERE users.is_owner ORDER BY created_at, id LIMIT 1)
                LIMIT 1
            ) AS member ON true
            LEFT JOIN workspaces ON workspaces.id = member.workspace_id
            ${ROLE_JOIN}
            WHERE ${by === 'email' ? 'users.email' : 'users.id'} = $1
        `, [value]);
        return rows[0];
    }

    async #readLimits(): Promise<{ maxFailures: number; lockMinutes: number }> {
        const { rows } = await this.#pool.query<{ key: string; value: unknown }>(
            "SELECT key, value FROM app_settings WHERE key IN ('max_login_attempts', 'account_lockout_duration')"
        );
        const read = (key: string, defaultValue: number) => {
            const value = Number(rows.find(row => row.key === key)?.value);
            return Number.isInteger(value) && value > 0 ? value : defaultValue;
        };
        return {
            maxFailures: read('max_login_attempts', DEFAULT_MAX_FAILURES),
            lockMinutes: read('account_lockout_duration', DEFAULT_LOCK_MINUTES)
        };
    }
}
