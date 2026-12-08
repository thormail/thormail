import { cpus, freemem, hostname, loadavg, networkInterfaces, totalmem } from 'node:os';
import type { Logger } from '@thormail/shared/logger';
import type { Pool } from 'pg';
import type { DeliveryResult } from '../delivery/delivery.ts';

/** The backend removes a worker from the dashboard after 30 seconds without a heartbeat. */
const INTERVAL_MS = 5_000;

const round = (value: number, decimals: number) => Number(value.toFixed(decimals));

function ownAddress(): string {
    const addresses = Object.values(networkInterfaces()).flatMap(list => list ?? []);
    return addresses.find(({ family, internal }) => family === 'IPv4' && !internal)?.address ?? '127.0.0.1';
}

/** Tells the dashboard that this worker is alive and how it is doing. */
export class Heartbeat {
    readonly #pool: Pool;
    readonly #logger: Logger;
    readonly #workerId: string;
    readonly #workerName: string;
    readonly #concurrency: number;
    readonly #adapterStats: () => { active_workspaces: number; paused_adapters: number };
    readonly #onSaved: () => Promise<void>;
    readonly #startedAt = new Date();
    readonly #session = { success: 0, failed: 0 };
    #activeJobs = 0;
    #window = { success: 0, failed: 0, lagMs: 0 };
    #measuredAt = performance.now();
    #cpu = process.cpuUsage();
    #timer: NodeJS.Timeout | undefined;

    constructor({ pool, logger, workerId, workerName, concurrency, adapterStats, onSaved = async () => {} }: {
        pool: Pool;
        logger: Logger;
        workerId: string;
        workerName: string;
        /** Messages that it can send at the same time. */
        concurrency: number;
        adapterStats: () => { active_workspaces: number; paused_adapters: number };
        /** Called after each heartbeat that reached the database, so a health check knows that the worker is alive. */
        onSaved?: () => Promise<void>;
    }) {
        this.#pool = pool;
        this.#logger = logger;
        this.#workerId = workerId;
        this.#workerName = workerName;
        this.#concurrency = concurrency;
        this.#adapterStats = adapterStats;
        this.#onSaved = onSaved;
    }

    async start(): Promise<void> {
        await this.#send();
        this.#timer = setInterval(() => void this.#send(), INTERVAL_MS);
    }

    async stop(): Promise<void> {
        clearInterval(this.#timer);
        await this.#pool.query('DELETE FROM worker_nodes WHERE id = $1', [this.#workerId]);
    }

    jobStarted(): void {
        this.#activeJobs++;
    }

    /** @param result Undefined when the job ended with an unexpected error. */
    jobEnded(result: DeliveryResult | undefined, lagMs: number): void {
        this.#activeJobs--;
        if (result === 'waiting' || result === 'lost') return;
        const outcome = result === 'sent' ? 'success' : 'failed';
        this.#window[outcome]++;
        this.#session[outcome]++;
        this.#window.lagMs += lagMs;
    }

    /** Returns the activity since the last call. */
    #measure() {
        const now = performance.now();
        const elapsedMs = Math.max(1, now - this.#measuredAt);
        const cpu = process.cpuUsage(this.#cpu);
        const { success, failed, lagMs } = this.#window;
        const processed = success + failed;

        this.#measuredAt = now;
        this.#cpu = process.cpuUsage();
        this.#window = { success: 0, failed: 0, lagMs: 0 };

        return {
            cpuPercentage: round((cpu.user + cpu.system) / 1000 / elapsedMs * 100, 2),
            metrics: {
                rpm: Math.round(processed / elapsedMs * 60_000),
                success_rate: processed > 0 ? round(success / processed * 100, 1) : 100,
                avg_lag_ms: processed > 0 ? Math.round(lagMs / processed) : 0
            }
        };
    }

    async #send(): Promise<void> {
        const { cpuPercentage, metrics } = this.#measure();
        const memory = process.memoryUsage();
        const metadata = {
            name: this.#workerName,
            ip: ownAddress(),
            concurrency: this.#concurrency,
            adapter_stats: { ...this.#adapterStats(), processing_jobs: this.#activeJobs },
            cpu: { load: loadavg(), percentage: cpuPercentage, cores: cpus().length },
            ram: { total: totalmem(), free: freemem(), used: memory.rss, percentage: round(memory.rss / totalmem() * 100, 2) },
            metrics,
            session_stats: this.#session,
            uptime: process.uptime()
        };
        try {
            await this.#pool.query(`
                INSERT INTO worker_nodes (id, hostname, pid, status, current_load, last_heartbeat, started_at, metadata)
                VALUES ($1, $2, $3, $4, $5, NOW(), $6, $7)
                ON CONFLICT (id) DO UPDATE SET
                    hostname = EXCLUDED.hostname, pid = EXCLUDED.pid, status = EXCLUDED.status,
                    current_load = EXCLUDED.current_load, last_heartbeat = EXCLUDED.last_heartbeat,
                    started_at = EXCLUDED.started_at, metadata = EXCLUDED.metadata
            `, [
                this.#workerId, hostname(), process.pid, this.#activeJobs > 0 ? 'processing' : 'idle',
                this.#activeJobs, this.#startedAt, metadata
            ]);
        } catch (error) {
            this.#logger.warn('Heartbeat not saved', { error });
            return;
        }
        await this.#onSaved().catch((error: unknown) => this.#logger.warn('Health file not written', { error }));
    }
}
