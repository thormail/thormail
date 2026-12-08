import type { WorkerState } from './worker.ts';

export const STATE_COLORS: Record<WorkerState, string> = { sending: 'var(--good)', idle: 'var(--info)', failing: 'var(--bad)', late: 'var(--warning)' };
