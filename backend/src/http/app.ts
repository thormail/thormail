import type { IncomingMessage } from 'node:http';
import express, { type Express } from 'express';
import { createAdapterRoutes } from '../adapters/routes.ts';
import { createAlertRoutes } from '../alerts/routes.ts';
import { createAuthRoutes } from '../auth/routes.ts';
import {
    account, activityReports, adapterHealth, alerts, apiKeys, configuredAdapters, counters, counts, installer, jobBoard, login, members, messages, npm, passwordReset,
    passkeys, roles, rules, sessions, settings, suppression, templateLibrary, twoStep, webhooks, workers, workspaces
} from '../composition.ts';
import type { BackendConfig } from '../config/config.ts';
import { pool } from '../lib/db.ts';
import { logger } from '../lib/logger.ts';
import { createMemberRoutes } from '../members/routes.ts';
import { createRoleRoutes } from '../roles/routes.ts';
import { createSignInRoutes } from '../sign-in/routes.ts';
import { createMessageRoutes } from '../messages/routes.ts';
import { createQueueRoutes } from '../queue/routes.ts';
import { createRuleRoutes } from '../routing/routes.ts';
import { createRetentionRoutes, createSettingsRoutes } from '../settings/routes.ts';
import { createStatisticsRoutes } from '../statistics/routes.ts';
import { createSuppressionRoutes } from '../suppression/routes.ts';
import { createTemplateRoutes } from '../templates/routes.ts';
import { createWebhookRoutes } from '../webhooks/routes.ts';
import { createWorkspaceRoutes } from '../workspaces/routes.ts';
import { allowOrigins } from './cors.ts';
import { createErrorHandler } from './errors.ts';
import { createHealthCheck } from './health.ts';

/** Only while the request lives: a WeakMap forgets it after. */
const rawBodies = new WeakMap<IncomingMessage, Buffer>();

export function createApp({ corsOrigin, maxPayloadMb, trustProxyHops, requestsPerMinute }: BackendConfig): Express {
    const app = express();
    app.disable('x-powered-by');
    app.disable('etag');
    // The answers are data for a program, and some of them are secret: never guess their type or keep them in a cache.
    app.use((_request, response, next) => { response.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }); next(); });
    app.set('trust proxy', trustProxyHops);
    app.set('query parser', 'simple');

    const limit = `${maxPayloadMb}mb`;
    app.use(allowOrigins(corsOrigin));
    // The providers sign the bytes that they send, so the adapters receive them too.
    const keepBytes = (request: IncomingMessage, _response: unknown, bytes: Buffer) => { rawBodies.set(request, bytes); };
    app.use(express.json({ limit, verify: keepBytes }));
    app.use(express.urlencoded({ extended: true, limit, verify: keepBytes })); // Some providers send their webhooks as forms.
    app.use(express.text({ type: 'text/*', limit, verify: keepBytes })); // And some as text, such as Amazon SNS.

    app.get(['/health', '/api/health'], createHealthCheck({ pool, logger }));

    // Public API and webhooks. Their addresses never change.
    app.use('/v1', createMessageRoutes({ pool, messages, apiKeys, requestsPerMinute }));
    app.use('/api/v1/webhooks', createWebhookRoutes(webhooks, request => rawBodies.get(request) ?? Buffer.alloc(0)));

    // Dashboard. The routes without a session here check it inside.
    app.use('/api/auth', createAuthRoutes({ counters, sessions, login, passwordReset, account }));
    app.use('/api/auth', createSignInRoutes({ counters, sessions, login, account, twoStep, passkeys }));
    app.use('/api/workspace', sessions.middleware, createWorkspaceRoutes({ workspaces, adapters: configuredAdapters, health: adapterHealth, sessions, logger }));
    app.use('/api/queue', sessions.middleware, createQueueRoutes({ jobs: jobBoard, counts, workers, adapters: configuredAdapters }));
    app.use('/api/modules', sessions.middleware, createAdapterRoutes({ installer, npm }));
    app.use('/api/stats', sessions.middleware, createStatisticsRoutes({ counts, activity: activityReports, jobs: jobBoard }));
    app.use('/api/suppression', sessions.middleware, createSuppressionRoutes(suppression));
    app.use('/api/members', sessions.middleware, createMemberRoutes({ members, counters }));
    app.use('/api/roles', sessions.middleware, createRoleRoutes({ roles }));
    app.use('/api/settings', sessions.middleware, createSettingsRoutes({ settings, workspaces, templates: templateLibrary }));
    app.use('/api/notifications', sessions.middleware, createAlertRoutes(alerts));
    app.use('/api/adapter-rules', sessions.middleware, createRuleRoutes({ rules, counters }));
    app.use('/api/retention', sessions.middleware, createRetentionRoutes(settings));
    app.use('/api/templates', sessions.middleware, createTemplateRoutes(templateLibrary));

    app.use((_request, response) => { response.status(404).json({ error: 'Not found' }); });
    app.use(createErrorHandler(logger));
    return app;
}
