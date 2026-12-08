/** A worker as the backend lists it. It reports every few seconds. */
export interface WorkerNode {
    id: string;
    hostname: string;
    pid: number;
    /** Messages that it is sending now. */
    current_load: number;
    last_heartbeat: string;
    metadata: {
        name?: string;
        ip?: string;
        /** Messages that it can send at the same time. */
        concurrency?: number;
        /** Of the last seconds. */
        metrics?: { rpm: number; success_rate: number; avg_lag_ms?: number };
        /** In bytes. */
        ram?: { used: number; total?: number; free?: number };
        /** Of one core, because a worker uses only one. */
        cpu?: { percentage: number };
        adapter_stats?: { paused_adapters: number };
        session_stats?: { success: number; failed: number };
        /** Seconds since it started. */
        uptime?: number;
    };
}

export const WORKER_STATES = ['sending', 'idle', 'failing', 'late'] as const;
export type WorkerState = typeof WORKER_STATES[number];
export type WorkerProblem = 'late' | 'failing' | 'slow' | 'cpu' | 'memory' | 'paused';

/** A worker reports every 5 seconds, so this one missed two reports. */
const LATE_MS = 12_000;
export const GOOD_SUCCESS_RATE = 90;
/** A message waits this long when the workers cannot keep up. */
const SLOW_MS = 60_000;
const HIGH_CPU = 90;
/** The part of the memory of the server that is still free. */
const LOW_MEMORY = 0.05;

export const nameOfWorker = ({ hostname, metadata: { name } }: WorkerNode) => name || hostname;

export const messagesPerMinute = (workers: WorkerNode[]) => workers.reduce((sum, { metadata }) => sum + (metadata.metrics?.rpm ?? 0), 0);

/** The last report of all the workers. Comparing with it, the clock of this computer does not matter. */
export const latestReport = (workers: WorkerNode[]) => Math.max(0, ...workers.map(worker => Date.parse(worker.last_heartbeat)));

export function stateOf({ current_load, last_heartbeat, metadata: { metrics } }: WorkerNode, latestMs: number): WorkerState {
    if (latestMs - Date.parse(last_heartbeat) > LATE_MS) return 'late';
    if (metrics && metrics.rpm > 0 && metrics.success_rate < GOOD_SUCCESS_RATE) return 'failing';
    return current_load > 0 || (metrics?.rpm ?? 0) > 0 ? 'sending' : 'idle';
}

export const isInTrouble = (state: WorkerState) => state === 'late' || state === 'failing';

/** What somebody should look at, the most serious first. The other numbers of a worker that does not answer are old. */
export function findProblems(worker: WorkerNode, latestMs: number): WorkerProblem[] {
    const state = stateOf(worker, latestMs);
    if (state === 'late') return ['late'];
    const { metrics, cpu, ram, adapter_stats: adapters } = worker.metadata;
    const problems: WorkerProblem[] = [];
    if (state === 'failing') problems.push('failing');
    if ((metrics?.avg_lag_ms ?? 0) > SLOW_MS) problems.push('slow');
    if ((cpu?.percentage ?? 0) >= HIGH_CPU) problems.push('cpu');
    if (ram?.total && ram.free !== undefined && ram.free / ram.total < LOW_MEMORY) problems.push('memory');
    if ((adapters?.paused_adapters ?? 0) > 0) problems.push('paused');
    return problems;
}

/** Rounded down, so it is never 100 % when something failed. */
export const successRate = (sent: number, failed: number) => Math.floor(sent / (sent + failed) * 1000) / 10;

/** The total of a number of every worker. One that does not report it counts 0. */
export const sumOf = (workers: WorkerNode[], read: (worker: WorkerNode) => number | undefined): number =>
    workers.reduce((total, worker) => total + (read(worker) ?? 0), 0);
