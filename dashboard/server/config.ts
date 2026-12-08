import { readApiBase } from './page.ts';

/** @throws If a variable is not valid. */
export function readConfig(environment: Record<string, string | undefined>): { port: number; apiBase: string } {
    const port = Number(environment.PORT || 3000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a port number');
    return { port, apiBase: readApiBase(environment) };
}
