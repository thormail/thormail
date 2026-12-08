import type { Logger } from '@thormail/shared/logger';
import type { Pool, PoolClient } from 'pg';
import { inTransaction } from '../lib/transaction.ts';

/** For a result that fails each time it is applied. The others leave before: see `apply`. */
const MAX_AGE_MINUTES = 10;
const MIN_WAIT_SECONDS = 2;
const BATCH = 1_000;
/** Nothing in the backend checks who calls the webhooks: each adapter does it. */
const MAX_PER_WORKSPACE = 10_000;
const MAX_EVENT_CHARACTERS = 8_192;

export interface ProviderEvent {
    workspaceId: string;
    identifier: string;
    messageIdHash: string;
    adapterStatus: string;
    event: unknown;
}

/** Results of providers that arrived before the worker saved that the message was sent. */
export class EarlyEvents {
    readonly #pool: Pool;
    readonly #logger: Logger;

    constructor({ pool, logger }: { pool: Pool; logger: Logger }) {
        this.#pool = pool;
        this.#logger = logger;
    }

    /**
     * Saves the result if it can be of a message that a worker is sending now. One statement sees one moment: either the
     * send is not saved and the message is in process, or the answer is `sent`.
     */
    async save({ workspaceId, identifier, messageIdHash, adapterStatus, event }: ProviderEvent): Promise<'saved' | 'sent' | 'unknown'> {
        const details = JSON.stringify(event ?? null);
        const { rows: [found] } = await this.#pool.query<{ is_sent: boolean; is_full: boolean; is_saved: boolean }>(`
            WITH sent AS (
                SELECT 1 FROM email_queue WHERE message_id_hash = $3 AND workspace_id = $1 LIMIT 1
            ), space AS (
                SELECT COUNT(*) >= $6 AS is_full FROM (SELECT 1 FROM early_provider_events WHERE workspace_id = $1 LIMIT $6) AS waiting
            ), saved AS (
                INSERT INTO early_provider_events (workspace_id, adapter_id, message_id_hash, adapter_status, event)
                SELECT $1, $2, $3, $4, $5
                WHERE NOT EXISTS (SELECT 1 FROM sent)
                  AND EXISTS (SELECT 1 FROM email_queue WHERE status = 'processing' AND workspace_id = $1)
                  AND NOT (SELECT is_full FROM space)
                RETURNING 1
            )
            SELECT EXISTS (SELECT 1 FROM sent) AS is_sent, EXISTS (SELECT 1 FROM saved) AS is_saved,
                   NOT EXISTS (SELECT 1 FROM sent) AND (SELECT is_full FROM space) AS is_full
        `, [workspaceId, identifier, messageIdHash, adapterStatus, details.length > MAX_EVENT_CHARACTERS ? null : details, MAX_PER_WORKSPACE]);
        if (found?.is_sent) return 'sent';
        if (found?.is_full) this.#logger.warn('Result of a provider not saved: too many wait for their message', { workspaceId, identifier });
        return found?.is_saved ? 'saved' : 'unknown';
    }

    /**
     * Gives the results whose message is already saved as sent, oldest first. Each one leaves in the transaction that
     * applies it, so it is applied once, also with two backends.
     *
     * A result can only be of a message that was being sent when it arrived. When all of those ended, it is of another
     * program that uses the same account of the provider, and it leaves. Meanwhile it waits longer each time.
     */
    async apply(work: (event: ProviderEvent, client: PoolClient) => Promise<void>): Promise<void> {
        for (;;) {
            const { rows } = await this.#pool.query<{ id: string; is_sent: boolean; can_be_sent: boolean }>(`
                SELECT id, EXISTS (
                    SELECT 1 FROM email_queue AS job WHERE job.message_id_hash = early.message_id_hash AND job.workspace_id = early.workspace_id
                ) AS is_sent, EXISTS (
                    SELECT 1 FROM email_queue AS job WHERE job.status = 'processing' AND job.workspace_id = early.workspace_id AND job.locked_at <= early.created_at
                ) AS can_be_sent
                FROM early_provider_events AS early
                WHERE next_attempt_at <= NOW()
                ORDER BY id LIMIT $1
            `, [BATCH]);

            const waiting: string[] = [];
            const ofOthers: string[] = [];
            for (const { id, is_sent: isSent, can_be_sent: canBeSent } of rows) {
                if (!isSent) (canBeSent ? waiting : ofOthers).push(id);
                // One that fails waits too, so it never stops the ones behind it.
                else if (!await this.#take(id, work)) waiting.push(id);
            }
            if (ofOthers.length > 0) await this.#pool.query('DELETE FROM early_provider_events WHERE id = ANY($1::bigint[])', [ofOthers]);
            if (waiting.length > 0) await this.#postpone(waiting);
            if (rows.length < BATCH) return;
        }
    }

    async #take(id: string, work: (event: ProviderEvent, client: PoolClient) => Promise<void>): Promise<boolean> {
        return inTransaction(this.#pool, async client => {
            const { rows: [event] } = await client.query<ProviderEvent>(`
                DELETE FROM early_provider_events WHERE id = $1
                RETURNING workspace_id AS "workspaceId", adapter_id AS identifier, message_id_hash AS "messageIdHash",
                          adapter_status AS "adapterStatus", event
            `, [id]);
            if (event) await work(event, client);
            return true;
        }).catch((error: unknown) => {
            this.#logger.error('Result of a provider not applied', { error, id });
            return false;
        });
    }

    async #postpone(ids: string[]): Promise<void> {
        const { rowCount: expired } = await this.#pool.query(
            'DELETE FROM early_provider_events WHERE id = ANY($1::bigint[]) AND created_at < NOW() - make_interval(mins => $2)', [ids, MAX_AGE_MINUTES]
        );
        if (expired) this.#logger.warn('Results of providers deleted: they could not be applied in time', { results: expired, minutes: MAX_AGE_MINUTES });
        await this.#pool.query(`
            UPDATE early_provider_events SET next_attempt_at = NOW() + GREATEST(NOW() - created_at, make_interval(secs => $2))
            WHERE id = ANY($1::bigint[])
        `, [ids, MIN_WAIT_SECONDS]);
    }
}
