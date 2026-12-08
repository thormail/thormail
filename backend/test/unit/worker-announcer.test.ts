import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogger } from '@thormail/shared/logger';
import { createWorkerAnnouncer } from '../../src/workers/announce.ts';

const logger = createLogger({ service: 'test', write: () => {} });

for (const isMaster of [true, false]) {
    test(`master=${isMaster}: dashboards see every change, and ${isMaster ? 'one alert is sent for each connection' : 'no alert is sent'}`, () => {
        let changes = 0;
        const alerts: string[] = [];
        const announce = createWorkerAnnouncer({
            isMaster, logger,
            notifyDashboards: () => { changes++; },
            sendAlert: async ({ trigger }) => { alerts.push(trigger); throw new Error('A failed alert changes nothing'); }
        });
        for (const operation of ['created', 'updated', 'deleted'] as const) announce({ operation, worker: { id: 'w1', hostname: 'one' } });
        assert.equal(changes, 3);
        assert.deepEqual(alerts, isMaster ? ['worker_connected', 'worker_disconnected'] : []);
    });
}
