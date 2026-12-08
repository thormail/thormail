import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

/** The most events in one request. */
export const MAX_EVENTS = 100;
/** Longer than a request, so another worker only takes a destination when the first one died. */
const CLAIM_SECONDS = 30;
const RETRY_SECONDS = [30, 60, 5 * 60, 15 * 60];
const FIRST_DESTINATION = '00000000-0000-0000-0000-000000000000';

export interface StatusEvent {
    eventId: string;
    /** The ID that the application got when it sent the message. */
    id: string;
    event: string;
    adapterId: string | null;
    date: Date;
}

/** One address of one workspace, which belongs to this worker for a moment, with the events to tell it. */
export interface Delivery {
    destination: string;
    claim: string;
    workspaceId: string;
    url: string;
    apiKey: string;
    events: StatusEvent[];
}

/**
 * What the applications still have to know. A trigger writes the events (migration 083), and each destination has one request at
 * a time, so many events travel together and a slow application only delays its own.
 */
export class StatusEventStore {
    readonly #pool: Pool;
    /** The last destination that was looked at. The next search goes on from there, so all of them get their turn. */
    #last = FIRST_DESTINATION;

    constructor(pool: Pool) {
        this.#pool = pool;
    }

    /** @param busy Workspaces that already use their part of this worker. @returns Undefined when there is nothing to send now. */
    async claim(busy: string[]): Promise<Delivery | undefined> {
        for (;;) {
            const found = await this.#findFrom(this.#last, busy) ?? (this.#last === FIRST_DESTINATION ? undefined : await this.#findFrom(FIRST_DESTINATION, busy));
            this.#last = found ?? FIRST_DESTINATION;
            if (!found) return undefined;
            const claimed = await this.#take(found);
            if (claimed) return claimed;
            // Another worker was faster, or it already sent everything.
        }
    }

    /** Jumps from one destination to the next one in the index, so a destination with a million events costs the same as one with a single event. */
    async #findFrom(start: string, busy: string[]): Promise<string | undefined> {
        const { rows } = await this.#pool.query<{ destination: string }>(`
            WITH RECURSIVE found AS (
                (SELECT destination, workspace_id FROM status_events WHERE destination > $1 ORDER BY destination LIMIT 1)
                UNION ALL
                SELECT next.destination, next.workspace_id
                FROM found CROSS JOIN LATERAL (
                    SELECT destination, workspace_id FROM status_events WHERE destination > found.destination ORDER BY destination LIMIT 1
                ) AS next
            )
            SELECT destination FROM found
            WHERE workspace_id <> ALL($2::uuid[]) AND NOT EXISTS (
                SELECT 1 FROM status_destinations AS state WHERE state.id = found.destination AND GREATEST(state.claimed_until, state.next_attempt_at) > NOW()
            )
            LIMIT 1
        `, [start, busy]);
        return rows[0]?.destination;
    }

    async #take(destination: string): Promise<Delivery | undefined> {
        const claim = randomUUID();
        const { rows: [state] } = await this.#pool.query<{ batch_size: number }>(`
            INSERT INTO status_destinations AS state (id, claim, claimed_until, batch_size)
            VALUES ($1, $2, NOW() + make_interval(secs => ${CLAIM_SECONDS}), ${MAX_EVENTS})
            ON CONFLICT (id) DO UPDATE SET claim = EXCLUDED.claim, claimed_until = EXCLUDED.claimed_until
            WHERE GREATEST(state.claimed_until, state.next_attempt_at) <= NOW()
            RETURNING batch_size
        `, [destination, claim]);
        if (!state) return undefined;

        // Only events with the same number of tries go together, so one that the application always refuses does not stop the new ones.
        const { rows } = await this.#pool.query<StatusEvent & { workspaceId: string; url: string; apiKey: string | null }>(`
            SELECT event.id AS "eventId", event.request_id AS id, event.event, event.adapter_id AS "adapterId", event.created_at AS date,
                   event.workspace_id AS "workspaceId", event.webhook_url AS url, workspaces.api_key AS "apiKey"
            FROM status_events AS event LEFT JOIN workspaces ON workspaces.id = event.workspace_id
            WHERE event.destination = $1 AND event.attempts = (SELECT MIN(attempts) FROM status_events WHERE destination = $1)
            ORDER BY event.id
            LIMIT $2
        `, [destination, state.batch_size]);
        const [first] = rows;
        if (!first) {
            await this.#pool.query('DELETE FROM status_destinations WHERE id = $1 AND claim = $2 AND failures = 0', [destination, claim]);
            return undefined;
        }
        const { workspaceId, url, apiKey } = first;
        if (apiKey === null) {
            // The workspace was deleted, and nobody can check a signature any more.
            await this.#pool.query('WITH gone AS (DELETE FROM status_events WHERE destination = $1) DELETE FROM status_destinations WHERE id = $1', [destination]);
            return undefined;
        }
        const events = rows.map(({ eventId, id, event, adapterId, date }) => ({ eventId, id, event, adapterId, date }));
        return { destination, claim, workspaceId, url, apiKey, events };
    }

    /** Deletes exactly what was sent: other events can have arrived meanwhile. */
    async received({ destination, claim, events }: Delivery): Promise<void> {
        await this.#pool.query(`
            WITH told AS (
                DELETE FROM status_events WHERE id = ANY($3::uuid[])
            ), recovering AS (
                UPDATE status_destinations SET failures = 0, batch_size = LEAST(batch_size * 2, ${MAX_EVENTS}), claimed_until = NOW(), next_attempt_at = NOW()
                WHERE id = $1 AND claim = $2 AND batch_size < ${MAX_EVENTS}
            )
            DELETE FROM status_destinations WHERE id = $1 AND claim = $2 AND batch_size = ${MAX_EVENTS}
        `, [destination, claim, events.map(({ eventId }) => eventId)]);
    }

    /** The whole destination waits, and then it gets fewer events, so one that it refuses ends up alone. @returns The failures in a row. */
    async notReceived({ destination, claim, events }: Delivery): Promise<number> {
        const { rows: [state] } = await this.#pool.query<{ failures: number }>(`
            WITH tried AS (
                UPDATE status_events SET attempts = attempts + 1 WHERE id = ANY($3::uuid[])
            )
            UPDATE status_destinations
            SET failures = failures + 1, batch_size = GREATEST(batch_size / 10, 1), claimed_until = NOW(),
                next_attempt_at = NOW() + make_interval(secs => ($4::int[])[LEAST(failures + 1, cardinality($4::int[]))])
            WHERE id = $1 AND claim = $2
            RETURNING failures
        `, [destination, claim, events.map(({ eventId }) => eventId), RETRY_SECONDS]);
        return state?.failures ?? 0;
    }
}
