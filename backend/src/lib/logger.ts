import { createLogger } from '@thormail/shared/logger';
import { config } from '../config/env.ts';

export const logger = createLogger({ service: 'backend', level: config.logLevel });
