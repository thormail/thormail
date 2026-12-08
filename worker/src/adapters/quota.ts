import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';
import type { ConfiguredAdapter } from './directory.ts';

/**
 * Counts the messages that each adapter sends in the month.
 * An adapter with a limit takes one unit in the database before each send, so all the workers together
 * never pass the limit. Without a limit the count is only information and is saved in groups.
 */
export class QuotaCounter {
    readonly #pool: Pool;
    readonly #logger: Logger;
    readonly #unsaved = new Map<string, number>();

    constructor({ pool, logger }: { pool: Pool; logger: Logger }) {
        this.#pool = pool;
        this.#logger = logger;
    }

    /** Returns false when the month has no messages left. */
    async take(adapter: ConfiguredAdapter): Promise<boolean> {
        if (adapter.monthlyQuota <= 0) {
            this.#count(adapter.configId, 1);
            return true;
        }
        const { rowCount } = await this.#pool.query(`
            UPDATE email_providers_config
            SET quota_usage = COALESCE(quota_usage, 0) + 1
            WHERE id = $1 AND (COALESCE(monthly_quota, 0) <= 0 OR COALESCE(quota_usage, 0) < monthly_quota)
        `, [adapter.configId]);
        return rowCount === 1;
    }

    /** Gives back the unit of a message that was not sent. */
    async giveBack(adapter: ConfiguredAdapter): Promise<void> {
        this.#count(adapter.configId, -1);
        if (adapter.monthlyQuota > 0) await this.flush();
    }

    async flush(): Promise<void> {
        for (const [configId, count] of [...this.#unsaved]) {
            this.#unsaved.delete(configId);
            if (count === 0) continue;
            try {
                await this.#pool.query(`
                    UPDATE email_providers_config
                    SET quota_usage = GREATEST(0, COALESCE(quota_usage, 0) + $2)
                    WHERE id = $1
                `, [configId, count]);
            } catch (error) {
                this.#count(configId, count);
                this.#logger.warn('Adapter usage not saved, it will be tried again', { error, configId });
            }
        }
    }

    #count(configId: string, amount: number): void {
        this.#unsaved.set(configId, (this.#unsaved.get(configId) ?? 0) + amount);
    }
}
