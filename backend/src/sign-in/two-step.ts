import type { CredentialsCipher } from '@thormail/shared/credentials';
import type { Pool, PoolClient } from 'pg';
import { HttpError } from '../http/errors.ts';
import { inTransaction } from '../lib/transaction.ts';
import { createRecoveryCodes, hashCode } from './recovery-codes.ts';
import { createTotpSecret, findStep, totpUri } from './totp.ts';

/** Removes the second step of a user, in the transaction of the caller. */
export async function removeTwoStep(client: PoolClient, userId: string): Promise<void> {
    await client.query('UPDATE users SET two_step_secret_enc = NULL, two_step_since = NULL, two_step_last_step = NULL WHERE id = $1', [userId]);
    await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
}

export interface TwoStepState {
    isOn: boolean;
    recoveryCodesLeft: number;
}

/** The second step of the sign-in: a code of an authenticator app, or a recovery code. */
export class TwoStep {
    readonly #pool: Pool;
    readonly #cipher: CredentialsCipher;
    readonly #now: () => number;

    constructor({ pool, cipher, now = Date.now }: { pool: Pool; cipher: CredentialsCipher; now?: () => number }) {
        this.#pool = pool;
        this.#cipher = cipher;
        this.#now = now;
    }

    async state(userId: string): Promise<TwoStepState> {
        const { rows: [row] } = await this.#pool.query<{ isOn: boolean; left: number }>(`
            SELECT users.two_step_since IS NOT NULL AS "isOn",
                   (SELECT count(*)::int FROM recovery_codes WHERE user_id = users.id AND used_at IS NULL) AS left
            FROM users WHERE id = $1
        `, [userId]);
        return { isOn: row?.isOn ?? false, recoveryCodesLeft: row?.left ?? 0 };
    }

    /** A new secret for the app. It works only after `turnOn` receives one of its codes. @throws 400 if it is already on. */
    async start(userId: string, email: string): Promise<{ secret: string; uri: string }> {
        const secret = createTotpSecret();
        const { rowCount } = await this.#pool.query(
            'UPDATE users SET two_step_secret_enc = $2 WHERE id = $1 AND two_step_since IS NULL', [userId, this.#cipher.encrypt(secret)]
        );
        if (!rowCount) throw new HttpError(400, 'two_step.already_on');
        return { secret, uri: totpUri(secret, email) };
    }

    /** Turns it on with a code of the new secret, and returns the recovery codes, which are shown only now. */
    async turnOn(userId: string, code: string): Promise<string[]> {
        return await inTransaction(this.#pool, async client => {
            const { rows: [row] } = await client.query<{ secret: string | null; since: Date | null }>(
                'SELECT two_step_secret_enc AS secret, two_step_since AS since FROM users WHERE id = $1 FOR UPDATE', [userId]
            );
            if (!row?.secret || row.since) throw new HttpError(400, 'two_step.not_started');
            const step = findStep(this.#cipher.decrypt(row.secret), code, this.#now());
            if (step === undefined) throw new HttpError(400, 'two_step.wrong_code');
            await client.query('UPDATE users SET two_step_since = NOW(), two_step_last_step = $2 WHERE id = $1', [userId, step]);
            return await this.#replaceCodes(client, userId);
        });
    }

    async turnOff(userId: string): Promise<void> {
        await inTransaction(this.#pool, client => removeTwoStep(client, userId));
    }

    /** New recovery codes. The old ones stop working. @throws 400 if the second step is off. */
    async newRecoveryCodes(userId: string): Promise<string[]> {
        return await inTransaction(this.#pool, async client => {
            const { rowCount } = await client.query('SELECT 1 FROM users WHERE id = $1 AND two_step_since IS NOT NULL FOR UPDATE', [userId]);
            if (!rowCount) throw new HttpError(400, 'two_step.off');
            return await this.#replaceCodes(client, userId);
        });
    }

    /** Whether the code is right. Each code of the app and each recovery code works only once. */
    async check(userId: string, code: string): Promise<boolean> {
        const { rows: [row] } = await this.#pool.query<{ secret: string | null }>(
            'SELECT two_step_secret_enc AS secret FROM users WHERE id = $1 AND two_step_since IS NOT NULL', [userId]
        );
        if (!row?.secret) return false;
        const step = findStep(this.#cipher.decrypt(row.secret), code.trim(), this.#now());
        if (step !== undefined) {
            // A code that somebody saw is not used again, also at the same moment: the update decides.
            const { rowCount } = await this.#pool.query(
                'UPDATE users SET two_step_last_step = $2 WHERE id = $1 AND (two_step_last_step IS NULL OR two_step_last_step < $2)', [userId, step]
            );
            return rowCount === 1;
        }
        const { rowCount } = await this.#pool.query(
            'UPDATE recovery_codes SET used_at = NOW() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL', [userId, hashCode(code)]
        );
        return rowCount === 1;
    }

    async #replaceCodes(client: PoolClient, userId: string): Promise<string[]> {
        const codes = createRecoveryCodes();
        await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
        await client.query('INSERT INTO recovery_codes (user_id, code_hash) SELECT $1, unnest($2::bytea[])', [userId, codes.map(hashCode)]);
        return codes;
    }
}
