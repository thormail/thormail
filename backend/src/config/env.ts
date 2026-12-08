import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type BackendConfig, readConfig } from './config.ts';

function loadConfig(): BackendConfig {
    const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    try {
        return readConfig(process.env);
    } catch (error) {
        console.error((error as Error).message);
        process.exit(1);
    }
}

/** The configuration of this process. A variable of the environment wins over the same one in `backend/.env`. */
export const config = loadConfig();
