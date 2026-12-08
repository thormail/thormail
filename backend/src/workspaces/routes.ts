import { isObject, type JsonObject } from '@thormail/shared/json';
import type { Logger } from '@thormail/shared/logger';
import { type Request, Router } from 'express';
import { UUID } from '@thormail/shared/uuid';
import type { AdapterHealth } from '../adapters/adapter-health.ts';
import type { AdapterSettings, ConfiguredAdapters } from '../adapters/configured-adapters.ts';
import type { Sessions } from '../auth/session.ts';
import { MAX_INTEGER, readInteger, readObject, readText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { can, forbidden, requireAnyPermission, requireOwner, requirePermission, workspaceSession } from '../http/roles.ts';
import type { Permission } from '@thormail/shared/permissions';
import type { WorkspaceStore } from './workspace-store.ts';

const MAX_NAME_LENGTH = 255;
const MAX_IDENTIFIER_LENGTH = 100;

function readName(body: unknown): string {
    const name = readText(readObject(body), 'name')?.trim();
    if (!name) throw new HttpError(400, 'Workspace name is required');
    if (name.length > MAX_NAME_LENGTH) throw new HttpError(400, 'Workspace name is too long');
    return name;
}

function readIdentifier(body: JsonObject): string {
    const identifier = readText(body, 'identifier');
    if (!identifier || identifier.length > MAX_IDENTIFIER_LENGTH) throw new HttpError(400, 'Provider identifier is required');
    return identifier;
}

/** Undefined means the saved ones. */
function readCredentials(body: JsonObject): JsonObject | undefined {
    if (body.credentials === undefined) return undefined;
    if (!isObject(body.credentials)) throw new HttpError(400, 'Credentials are required');
    return body.credentials;
}

const readSettings = (body: JsonObject): AdapterSettings => ({
    identifier: readIdentifier(body),
    credentials: readCredentials(body),
    priority: readInteger(body, 'priority', { defaultValue: 0, min: -MAX_INTEGER, max: MAX_INTEGER }),
    isActive: body.isActive !== false,
    monthlyQuota: readInteger(body, 'monthlyQuota', { defaultValue: 0, min: 0, max: MAX_INTEGER }),
    quotaResetDay: readInteger(body, 'quotaResetDay', { defaultValue: 1, min: 1, max: 31 })
});

/** The workspaces of the user, and the adapters of the current one. */
export function createWorkspaceRoutes({ workspaces, adapters, health, sessions, logger }: {
    logger: Logger;
    workspaces: WorkspaceStore;
    adapters: ConfiguredAdapters;
    health: AdapterHealth;
    sessions: Sessions;
}): Router {
    const router = Router();
    /** The workspace of the address can be another one than the current, so its own role decides. */
    const findWorkspace = async (request: Request, workspaceId: unknown, permission?: Permission) => {
        const workspace = typeof workspaceId === 'string' && UUID.test(workspaceId)
            ? await workspaces.find(request.user!.userId, workspaceId)
            : undefined;
        if (!workspace) throw new HttpError(404, 'Workspace not found');
        if (permission && !workspace.membership.permissions.includes(permission)) {
            throw forbidden([permission]);
        }
        return workspace;
    };

    // The rules name the adapters of the workspace too.
    router.get('/config', requireAnyPermission('adapters.view', 'rules.view'), async (request, response) => {
        const { workspaceId, isOwner } = workspaceSession(request);
        // The saved credentials go only to the owner of the installation. The others keep them or write them all again.
        response.json(await adapters.list(workspaceId, { withCredentials: isOwner }));
    });
    router.post('/config', requireAnyPermission('adapters.create', 'adapters.edit'), async (request, response) => {
        const session = workspaceSession(request);
        const settings = readSettings(readObject(request.body));
        const permission = await adapters.isConfigured(session.workspaceId, settings.identifier) ? 'adapters.edit' : 'adapters.create';
        if (!can(session, permission)) throw forbidden([permission]);
        await adapters.save(session.workspaceId, settings);
        response.json({ success: true, message: 'Configuration updated successfully' });
    });
    router.delete('/config', requirePermission('adapters.delete'), async (request, response) => {
        await adapters.delete(workspaceSession(request).workspaceId, readIdentifier(readObject(request.body)));
        response.json({ success: true, message: 'Configuration deleted successfully' });
    });
    router.post('/config/reset-health', requirePermission('adapters.edit'), async (request, response) => {
        if (!await health.reset(workspaceSession(request).workspaceId, readIdentifier(readObject(request.body)))) throw new HttpError(404, 'Adapter not found');
        response.json({ success: true });
    });
    router.post('/config/test', requireAnyPermission('adapters.create', 'adapters.edit'), async (request, response) => {
        const body = readObject(request.body);
        try {
            response.json(await adapters.test(workspaceSession(request).workspaceId, readIdentifier(body), readCredentials(body)));
        } catch (error) {
            if (error instanceof HttpError) throw error;
            // The answer of the provider can have secrets, so it is not shown. The log has it, for whoever runs the server.
            logger.warn('Adapter test failed', { error, workspaceId: workspaceSession(request).workspaceId, identifier: readIdentifier(body) });
            throw new HttpError(400, 'Failed to test configuration', {
                message: 'The configuration could not be validated. Please check your credentials.'
            });
        }
    });

    router.get('/', async (request, response) => {
        response.json(await workspaces.list(request.user!.userId));
    });
    // Only the owner creates and deletes workspaces, and then adds their people.
    router.post('/', requireOwner, async (request, response) => {
        response.status(201).json(await workspaces.create(readName(request.body)));
    });
    router.post('/switch', async (request, response) => {
        const { id, name, membership } = await findWorkspace(request, readObject(request.body).workspaceId);
        response.json({ token: sessions.createToken({ ...request.user!, workspaceId: id }), workspace: { id, name, ...membership } });
    });
    router.get('/:id', async (request, response) => {
        const { id, name, membership, apiKey } = await findWorkspace(request, request.params.id);
        response.json({ id, name, ...membership, api_key: membership.permissions.includes('settings.view') ? apiKey : undefined });
    });
    router.put('/:id', async (request, response) => {
        const name = readName(request.body);
        const { id } = await findWorkspace(request, request.params.id, 'settings.edit');
        await workspaces.rename(id, name);
        response.json({ id, name });
    });
    router.post('/:id/regenerate-key', async (request, response) => {
        const { id } = await findWorkspace(request, request.params.id, 'settings.edit');
        response.json({ apiKey: await workspaces.replaceApiKey(id), message: 'API Key regenerated successfully' });
    });
    router.delete('/:id', requireOwner, async (request, response) => {
        const { id } = await findWorkspace(request, request.params.id);
        await workspaces.delete(id);
        response.json({ message: 'Workspace deleted successfully' });
    });

    return router;
}
