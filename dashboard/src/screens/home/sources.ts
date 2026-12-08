import type { Query } from '../../api/client.ts';
import type { Topic } from '../../data/query-cache.ts';

/** Where the data comes from. Several parts of the screen use the same one, and the server is asked once. */
export type Source = [path: string, options: { topics: readonly Topic[]; query?: Query }];

const QUEUE: readonly Topic[] = ['queue'];

export const TODAY_SOURCE: Source = ['/api/stats/today', { topics: QUEUE }];
export const HEALTH_SOURCE: Source = ['/api/stats/health', { topics: QUEUE }];
export const QUEUE_SOURCE: Source = ['/api/queue/stats', { topics: QUEUE, query: { range: '7d' } }];
export const WORKERS_SOURCE: Source = ['/api/queue/workers', { topics: ['workers'] }];

export const ofQueue = (path: string, query?: Query): Source => [path, { topics: QUEUE, ...query && { query } }];
