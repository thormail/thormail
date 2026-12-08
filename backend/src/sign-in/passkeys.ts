import {
    type AuthenticationResponseJSON, type AuthenticatorTransport, generateAuthenticationOptions, generateRegistrationOptions,
    type RegistrationResponseJSON, verifyAuthenticationResponse, verifyRegistrationResponse
} from '@simplewebauthn/server';
import type { Pool } from 'pg';
import { HttpError } from '../http/errors.ts';

const CHALLENGE_MINUTES = 5;
const MAX_NAME_LENGTH = 100;

export interface Passkey {
    id: string;
    name: string;
    createdAt: Date;
    lastUsedAt: Date | null;
}

interface SavedPasskey {
    userId: string;
    credentialId: string;
    publicKey: Buffer;
    signCount: string;
    transports: string[];
}

/**
 * Passkeys of the dashboard (WebAuthn), to sign in without a password. A passkey is already two steps: the device,
 * and the fingerprint, face or PIN that opens it, which is always required. Each challenge is answered once, in a few minutes.
 */
export class Passkeys {
    readonly #pool: Pool;
    readonly #url: URL | undefined;

    constructor({ pool, dashboardUrl }: { pool: Pool; dashboardUrl: URL | undefined }) {
        this.#pool = pool;
        this.#url = dashboardUrl;
    }

    /** Without the address of the dashboard there are no passkeys: each one belongs to an address. */
    get isAvailable(): boolean {
        return this.#url !== undefined;
    }

    async list(userId: string): Promise<Passkey[]> {
        const { rows } = await this.#pool.query<Passkey>(
            'SELECT id, name, created_at AS "createdAt", last_used_at AS "lastUsedAt" FROM passkeys WHERE user_id = $1 ORDER BY created_at', [userId]
        );
        return rows;
    }

    async registrationOptions(user: { id: string; email: string }) {
        const url = this.#site();
        const { rows: existing } = await this.#pool.query<{ id: string; transports: string[] }>(
            'SELECT credential_id AS id, transports FROM passkeys WHERE user_id = $1', [user.id]
        );
        const options = await generateRegistrationOptions({
            rpName: 'ThorMail',
            rpID: url.hostname,
            userName: user.email,
            userID: Buffer.from(user.id),
            attestationType: 'none',
            // A device that already has a passkey of the user does not make a second one.
            excludeCredentials: existing.map(({ id, transports }) => ({ id, transports: transports as AuthenticatorTransport[] })),
            authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
        });
        return { challengeId: await this.#saveChallenge('register', options.challenge, user.id), options };
    }

    /** @throws {HttpError} 400 'passkeys.not_valid' when the answer of the device does not prove the challenge. */
    async register(userId: string, { challengeId, response, name }: { challengeId: string; response: RegistrationResponseJSON; name: string }): Promise<void> {
        const url = this.#site();
        const challenge = await this.#takeChallenge(challengeId, 'register', userId);
        const result = await verifyRegistrationResponse({
            response, expectedChallenge: challenge, expectedOrigin: url.origin, expectedRPID: url.hostname, requireUserVerification: true
        }).catch(() => undefined);
        if (!result?.verified) throw new HttpError(400, 'passkeys.not_valid');
        const { credential } = result.registrationInfo;
        const { rowCount } = await this.#pool.query(`
            INSERT INTO passkeys (user_id, credential_id, public_key, sign_count, transports, name) VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (credential_id) DO NOTHING
        `, [userId, credential.id, Buffer.from(credential.publicKey), credential.counter, credential.transports ?? [], name.trim().slice(0, MAX_NAME_LENGTH) || 'Passkey']);
        if (!rowCount) throw new HttpError(400, 'passkeys.already_added');
    }

    async delete(userId: string, passkeyId: string): Promise<void> {
        const { rowCount } = await this.#pool.query('DELETE FROM passkeys WHERE user_id = $1 AND id = $2', [userId, passkeyId]);
        if (!rowCount) throw new HttpError(404, 'passkeys.not_found');
    }

    /** Options to sign in with any passkey of this dashboard: the device says whose it is. */
    async signInOptions() {
        const options = await generateAuthenticationOptions({ rpID: this.#site().hostname, userVerification: 'required' });
        return { challengeId: await this.#saveChallenge('sign_in', options.challenge, null), options };
    }

    /**
     * The user of the passkey that answered the challenge.
     * @throws {HttpError} 400 'passkeys.not_valid' for an unknown passkey or a wrong answer.
     */
    async signIn({ challengeId, response }: { challengeId: string; response: AuthenticationResponseJSON }): Promise<string> {
        const url = this.#site();
        const challenge = await this.#takeChallenge(challengeId, 'sign_in', null);
        const { rows: [saved] } = await this.#pool.query<SavedPasskey>(`
            SELECT user_id AS "userId", credential_id AS "credentialId", public_key AS "publicKey", sign_count AS "signCount", transports
            FROM passkeys WHERE credential_id = $1
        `, [response.id]);
        if (!saved) throw new HttpError(400, 'passkeys.not_valid');
        const result = await verifyAuthenticationResponse({
            response, expectedChallenge: challenge, expectedOrigin: url.origin, expectedRPID: url.hostname, requireUserVerification: true,
            credential: { id: saved.credentialId, publicKey: new Uint8Array(saved.publicKey), counter: Number(saved.signCount), transports: saved.transports as AuthenticatorTransport[] }
        }).catch(() => undefined);
        if (!result?.verified) throw new HttpError(400, 'passkeys.not_valid');
        await this.#pool.query(
            'UPDATE passkeys SET sign_count = $2, last_used_at = NOW() WHERE credential_id = $1', [saved.credentialId, result.authenticationInfo.newCounter]
        );
        return saved.userId;
    }

    #site(): URL {
        if (!this.#url) throw new HttpError(400, 'passkeys.not_available');
        return this.#url;
    }

    async #saveChallenge(purpose: 'register' | 'sign_in', challenge: string, userId: string | null): Promise<string> {
        await this.#pool.query('DELETE FROM passkey_challenges WHERE expires_at < NOW()');
        const { rows: [saved] } = await this.#pool.query<{ id: string }>(`
            INSERT INTO passkey_challenges (user_id, purpose, challenge, expires_at)
            VALUES ($1, $2, $3, NOW() + make_interval(mins => $4)) RETURNING id
        `, [userId, purpose, challenge, CHALLENGE_MINUTES]);
        return saved!.id;
    }

    /** Deletes the challenge as it reads it, so an answer cannot be sent twice. */
    async #takeChallenge(challengeId: string, purpose: 'register' | 'sign_in', userId: string | null): Promise<string> {
        const { rows: [saved] } = await this.#pool.query<{ challenge: string }>(`
            DELETE FROM passkey_challenges
            WHERE id = $1 AND purpose = $2 AND user_id IS NOT DISTINCT FROM $3 AND expires_at > NOW()
            RETURNING challenge
        `, [challengeId, purpose, userId]);
        if (!saved) throw new HttpError(400, 'passkeys.expired');
        return saved.challenge;
    }
}
