import { toSignalOptions } from '@thormail/shared/database';
import pg from 'pg';
import { config } from '../config/env.ts';
import { logger } from './logger.ts';

const POOL_SIZE = 10;

export const pool = new pg.Pool({ ...config.db, max: POOL_SIZE });
// Without this listener, losing an idle connection would stop the process.
pool.on('error', error => logger.warn('Idle database connection lost', { error }));

/** A connection that only receives signals. */
export const createSignalClient = () => new pg.Client(toSignalOptions(config.db));
