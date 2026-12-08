import { resolve } from 'node:path';
import { readConfig } from './config.ts';
import { createDashboardServer } from './server.ts';

const { port, apiBase } = readConfig(process.env);
const server = await createDashboardServer({ folder: resolve(import.meta.dirname, '../dist'), apiBase });
server.listen(port);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
        server.close();
        server.closeIdleConnections();
    });
}
