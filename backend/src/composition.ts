import { QueueActivity } from '@thormail/shared/activity';
import { AdapterRegistry } from '@thormail/shared/adapters/registry';
import { createCredentialsCipher } from '@thormail/shared/credentials';
import type { DatabaseSignals, SignalListener } from '@thormail/shared/signals';
import { AdapterHealth } from './adapters/adapter-health.ts';
import { ConfiguredAdapters } from './adapters/configured-adapters.ts';
import { AdapterInstaller } from './adapters/installer.ts';
import { NpmClient } from './adapters/npm-client.ts';
import { Alerts } from './alerts/alerts.ts';
import { Monitor } from './alerts/monitor.ts';
import { Account } from './auth/account.ts';
import { Counters } from './auth/counters.ts';
import { Login } from './auth/login.ts';
import { PasswordReset } from './auth/password-reset.ts';
import { Sessions } from './auth/session.ts';
import { config } from './config/env.ts';
import { Partitions } from './database/partitions.ts';
import { pool } from './lib/db.ts';
import { logger } from './lib/logger.ts';
import type { LiveUpdates } from './live/live-updates.ts';
import { Cleaner } from './maintenance/cleaner.ts';
import { Scheduler } from './maintenance/scheduler.ts';
import { MemberStore } from './members/member-store.ts';
import { RoleStore } from './roles/role-store.ts';
import { Passkeys } from './sign-in/passkeys.ts';
import { TwoStep } from './sign-in/two-step.ts';
import { ApiKeyCheck } from './messages/api-key.ts';
import { JobStore } from './messages/job-store.ts';
import { MessageService } from './messages/message-service.ts';
import { SystemEmail } from './messages/system-email.ts';
import { JobBoard } from './queue/job-board.ts';
import { RuleStore } from './routing/rule-store.ts';
import { WorkspaceRouter } from './routing/workspace-router.ts';
import { SettingsStore } from './settings/settings-store.ts';
import { ActivityReports } from './statistics/activity-reports.ts';
import { DailyCounts } from './statistics/daily-counts.ts';
import { SuppressionList } from './suppression/suppression-list.ts';
import { TemplateLibrary } from './templates/template-library.ts';
import { TemplateStore } from './templates/template-store.ts';
import { EarlyEvents } from './webhooks/early-events.ts';
import { WebhookService } from './webhooks/webhook-service.ts';
import { WorkerList } from './workers/worker-list.ts';
import { WorkspaceStore } from './workspaces/workspace-store.ts';

const ADAPTER_SYNC_SECONDS = 5 * 60;

/** Creates the parts of the backend and connects them. Everything else receives what it needs. */
const activity = new QueueActivity({ database: pool, logger });
export const suppression = new SuppressionList(pool);
export const apiKeys = new ApiKeyCheck(pool);
const templates = new TemplateStore(pool);
const router = new WorkspaceRouter({ pool, logger });
const jobs = new JobStore({ pool, idempotencySeconds: config.idempotencySeconds });
export const messages = new MessageService({ jobs, templates, suppression, router, activity });
const systemEmail = new SystemEmail({ pool, messages, logger });

export const counters = new Counters(pool);
export const sessions = new Sessions({ pool, secret: config.jwtSecret });
const cipher = createCredentialsCipher(config.encryptionKey);
export const twoStep = new TwoStep({ pool, cipher });
export const passkeys = new Passkeys({ pool, dashboardUrl: config.dashboardUrl });
export const login = new Login({ pool, counters, sessions, twoStep });
export const passwordReset = new PasswordReset({ pool, counters, systemEmail, secret: config.jwtSecret, logger });
export const account = new Account({ pool, counters });

const registry = new AdapterRegistry({ database: pool, folder: config.extensionsFolder, logger, npmRegistry: config.npmRegistry });
export const npm = new NpmClient(() => registry.npmRegistry());
export const installer = new AdapterInstaller({ pool, npm, registry, logger, secret: config.jwtSecret });
export const configuredAdapters = new ConfiguredAdapters({ pool, registry, cipher });
export const webhooks = new WebhookService({ pool, adapters: configuredAdapters, early: new EarlyEvents({ pool, logger }), suppression, activity, logger });
export const workspaces = new WorkspaceStore(pool);
export const roles = new RoleStore(pool);
export const members = new MemberStore({ pool, systemEmail, logger, roles });
export const rules = new RuleStore(pool);
export const templateLibrary = new TemplateLibrary(pool);
export const jobBoard = new JobBoard({ pool, activity });
export const counts = new DailyCounts(pool);
export const activityReports = new ActivityReports(pool);
export const workers = new WorkerList(pool);
export const adapterHealth = new AdapterHealth(pool);
export const settings = new SettingsStore(pool);
export const alerts = new Alerts({ settings, cipher, logger });
const monitor = new Monitor({ pool, workers, alerts });
const partitions = new Partitions({ pool, logger });
const cleaner = new Cleaner(pool);
export const scheduler = new Scheduler(logger);

/** Follows the changes that any instance makes. */
export function followChanges(signals: SignalListener<DatabaseSignals>): void {
    signals.on('workspace_update_signal', change => apiKeys.refresh(change.workspace_id));
    signals.on('routing_rules_update', change => router.refresh(change.workspace_id));
    signals.on('config_update_signal', change => router.refresh(change.workspace_id));
    signals.on('template_update', change => templates.refresh(change.id));
    signals.on('adapter_sync', () => {
        registry.sync().catch((error: unknown) => logger.error('Adapters not checked', { error }));
    });
}

/** Every instance receives all the signals, so it does not matter which one a dashboard is connected to. */
export function announceChanges(signals: SignalListener<DatabaseSignals>, live: LiveUpdates): void {
    signals.on('queue_activity', workspaceIds => {
        for (const workspaceId of workspaceIds) {
            counts.refresh(workspaceId);
            live.announce('queue', workspaceId);
        }
    });
    signals.on('config_update_signal', change => live.announce('adapters', change.workspace_id));
    signals.on('routing_rules_update', change => live.announce('rules', change.workspace_id));
    signals.on('template_update', change => live.announce('templates', change.workspace_id ?? undefined));
    signals.on('adapter_sync', () => live.announce('packages'));
}

/** Loads the installed adapters. A slow npm registry does not delay the start of the API. */
export function startAdapters(): void {
    let isStarted = false;
    scheduler.every(ADAPTER_SYNC_SECONDS, 'Load the adapters', async () => {
        if (isStarted) return registry.sync();
        await registry.start();
        isStarted = true;
    });
}

/** The work that only one instance can do. The partitions must be ready before the first message. */
export async function startMaintenance(): Promise<void> {
    await partitions.maintain().catch((error: unknown) => logger.error('Partitions not ready. They are tried again in an hour', { error }));

    scheduler.every(2, 'Apply the results that arrived before their message was saved', () => webhooks.applyEarly());
    scheduler.every(10, 'Delete the workers that are gone', () => workers.deleteGone());
    scheduler.every(30, 'Update the health of the adapters', () => adapterHealth.update());
    scheduler.every(60, 'Return the stuck jobs to the queue', async () => {
        const jobs = await cleaner.recoverJobs();
        if (jobs > 0) logger.warn('Stuck jobs returned to the queue', { jobs });
    });
    scheduler.every(60, 'Look for problems', () => monitor.run());
    scheduler.every(5 * 60, 'Recover the idle adapters', () => adapterHealth.recoverIdle());
    scheduler.every(5 * 60, 'Delete the status events that nobody received', async () => {
        const events = await cleaner.expireStatusEvents();
        if (events > 0) logger.warn('Status events deleted: their applications did not receive them in a day', { events });
    });
    scheduler.every(10 * 60, 'Start the monthly quotas', () => cleaner.resetQuotas());
    scheduler.every(60 * 60, 'End the messages that waited too long', async () => {
        const messages = await cleaner.expirePending();
        if (messages > 0) logger.warn('Messages not sent because they waited too long', { messages });
    });
    scheduler.every(60 * 60, 'Delete what expired', async () => {
        await cleaner.deleteExpired();
        await adapterHealth.deleteOld();
        await partitions.maintain();
    });
}
