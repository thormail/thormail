import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';
import type { SystemEmail } from '../messages/system-email.ts';
import type { Counters } from './counters.ts';
import { failuresKey } from './login.ts';
import { hashPassword } from './password.ts';

const CODE_MINUTES = 15;
const MAX_TRIES_PER_CODE = 5;
const MAX_CODES_PER_HOUR = 5;

const emailContent = (code: string) => `
    <div style="text-align: center; padding: 20px 0;">
        <p>We received a request to reset your password. Use this code to continue:</p>
        <p style="font-size: 32px; font-weight: 700; letter-spacing: 8px; font-family: 'Courier New', monospace;">${code}</p>
        <p>The code expires in <strong>${CODE_MINUTES} minutes</strong>.</p>
        <p style="font-size: 13px;">If you did not ask for it, ignore this email. Your password does not change.</p>
    </div>
`;

/** Recovers an account with a code sent by email. */
export class PasswordReset {
    readonly #pool: Pool;
    readonly #counters: Counters;
    readonly #systemEmail: SystemEmail;
    readonly #secret: string;
    readonly #logger: Logger;

    constructor({ pool, counters, systemEmail, secret, logger }: {
        pool: Pool;
        counters: Counters;
        systemEmail: SystemEmail;
        secret: string;
        logger: Logger;
    }) {
        this.#pool = pool;
        this.#counters = counters;
        this.#systemEmail = systemEmail;
        this.#secret = secret;
        this.#logger = logger;
    }

    /** Never says if the account exists: the answer does not wait for the work. */
    request(email: string): void {
        this.#sendCode(email).catch((error: unknown) => this.#logger.error('Password reset code not sent', { error }));
    }

    /** Returns false if the code is wrong, expired, already used or tried too many times. */
    async finish({ email, code, newPassword }: { email: string; code: string; newPassword: string }): Promise<boolean> {
        const { rows: [saved] } = await this.#pool.query<{ user_id: string; code_hash: Buffer }>(`
            UPDATE password_reset_codes AS code SET tries = tries + 1
            FROM users
            WHERE users.id = code.user_id AND users.email = $1 AND code.expires_at > NOW() AND code.tries < $2
            RETURNING code.user_id, code.code_hash
        `, [email, MAX_TRIES_PER_CODE]);
        if (!saved || !timingSafeEqual(saved.code_hash, this.#hash(saved.user_id, code))) return false;

        // The code is deleted in the same statement, so it works only once. The open sessions end.
        const { rowCount } = await this.#pool.query(`
            WITH used AS (DELETE FROM password_reset_codes WHERE user_id = $1 AND code_hash = $2 RETURNING user_id)
            UPDATE users SET password_hash = $3, session_version = session_version + 1, updated_at = NOW()
            FROM used WHERE users.id = used.user_id
        `, [saved.user_id, saved.code_hash, await hashPassword(newPassword)]);
        if (rowCount !== 1) return false;
        // A passkey skips the password: one that somebody else added with this account must not survive the reset.
        await this.#pool.query('DELETE FROM passkeys WHERE user_id = $1', [saved.user_id]);
        await this.#counters.reset(failuresKey(email));
        return true;
    }

    async #sendCode(email: string): Promise<void> {
        const { rows: [user] } = await this.#pool.query<{ id: string }>(
            "SELECT id FROM users WHERE email = $1 AND status = 'active'", [email]
        );
        if (!user) return;
        const { count } = await this.#counters.increment(`reset-code:${user.id}`, 60 * 60);
        if (count > MAX_CODES_PER_HOUR) return;

        const code = String(randomInt(100_000, 1_000_000));
        await this.#pool.query(`
            INSERT INTO password_reset_codes (user_id, code_hash, expires_at) VALUES ($1, $2, NOW() + make_interval(mins => $3))
            ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, tries = 0
        `, [user.id, this.#hash(user.id, code), CODE_MINUTES]);
        await this.#systemEmail.send({ to: email, subject: 'Password Reset Code', html: emailContent(code) });
    }

    /** With a secret, because all the possible codes can be tried against a plain hash. */
    #hash(userId: string, code: string): Buffer {
        return createHmac('sha256', this.#secret).update(`password-reset:${userId}:${code}`).digest();
    }
}
