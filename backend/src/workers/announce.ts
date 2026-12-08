import type { Logger } from '@thormail/shared/logger';
import type { DatabaseSignals } from '@thormail/shared/signals';
import type { Alert } from '../alerts/alerts.ts';

type WorkerChange = DatabaseSignals['worker_update_signal'];

const ALERTS = {
    created: { trigger: 'worker_connected', title: 'Worker connected' },
    deleted: { trigger: 'worker_disconnected', title: 'Worker disconnected' },
    updated: undefined
} as const;

/**
 * Tells the open dashboards that a worker changed, and sends the alert that the user configured.
 * Every instance has its own dashboards, but only the master sends alerts, so each one is sent once.
 */
export function createWorkerAnnouncer({ isMaster, logger, notifyDashboards, sendAlert }: {
    isMaster: boolean;
    logger: Logger;
    notifyDashboards: () => void;
    sendAlert: (alert: Alert) => Promise<unknown>;
}): (change: WorkerChange) => void {
    return change => {
        notifyDashboards();
        const alert = ALERTS[change.operation];
        if (!isMaster || !alert) return;
        const { id, hostname } = change.worker;
        sendAlert({ ...alert, subject: hostname, lines: [`Worker: ${hostname}`, `ID: ${id}`] })
            .catch((error: unknown) => logger.error('Worker alert not sent', { error, workerId: id }));
    };
}
