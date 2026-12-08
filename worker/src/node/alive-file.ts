import { writeFile } from 'node:fs/promises';

/**
 * Writes an empty file again, so its modification time says when the worker last reached the database.
 * The worker has no HTTP server, so the health check of its Docker image reads this time instead.
 */
export const touch = (path: string) => () => writeFile(path, '');
