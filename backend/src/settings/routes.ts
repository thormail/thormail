import { withoutFinalSlashes } from '@thormail/shared/address';
import { DEFAULT_NPM_REGISTRY } from '@thormail/shared/adapters/registry';
import type { JsonObject } from '@thormail/shared/json';
import { Router } from 'express';
import { UUID } from '@thormail/shared/uuid';
import { DEFAULT_RETENTION_DAYS } from '../database/partitions.ts';
import { MAX_INTEGER, readInteger, readObject, readText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { requireOwner } from '../http/roles.ts';
import type { WorkspaceStore } from '../workspaces/workspace-store.ts';
import type { TemplateLibrary } from '../templates/template-library.ts';
import type { SettingsStore } from './settings-store.ts';

const NPM_TEST_TIMEOUT_MS = 5_000;
const MIN_RETENTION_DAYS = 30;
const MAX_RETENTION_DAYS = 3_650;

function readAddress(body: JsonObject, name: string): string {
    const address = readText(body, name)?.trim();
    if (!address) return '';
    if (!/^https?:$/.test(URL.parse(address)?.protocol ?? '')) throw new HttpError(400, `"${name}" must be an http or https address`);
    return withoutFinalSlashes(address);
}

/** How to read each setting. An empty value means the default one. */
const READERS: Record<string, (body: JsonObject, name: string) => unknown> = {
    transactional_workspace_id: (body, name) => {
        const id = readText(body, name) ?? '';
        if (id && !UUID.test(id)) throw new HttpError(400, 'The workspace does not exist');
        return id;
    },
    transactional_email_template_id: (body, name) => readInteger(body, name, { defaultValue: 0, min: 0, max: MAX_INTEGER }) || null,
    npm_registry: readAddress,
    max_login_attempts: (body, name) => readInteger(body, name, { defaultValue: 5, min: 1, max: 100 }),
    account_lockout_duration: (body, name) => readInteger(body, name, { defaultValue: 30, min: 1, max: 7 * 24 * 60 })
};
const KEYS = Object.keys(READERS);

async function testRegistry(address: string): Promise<{ success: boolean; error?: string }> {
    try {
        const response = await fetch(`${address}/express/latest`, { redirect: 'error', signal: AbortSignal.timeout(NPM_TEST_TIMEOUT_MS) });
        if (!response.ok) return { success: false, error: `HTTP ${response.status}` };
        const { version } = await response.json() as { version?: unknown };
        return version ? { success: true } : { success: false, error: 'Invalid response from registry' };
    } catch {
        return { success: false, error: 'The registry did not answer' };
    }
}

export function createSettingsRoutes({ settings, workspaces, templates }: { settings: SettingsStore; workspaces: WorkspaceStore; templates: TemplateLibrary }): Router {
    const router = Router();
    router.use(requireOwner);

    router.get('/global', async (_request, response) => {
        response.json(await settings.read(KEYS));
    });
    /** The settings that are missing do not change. */
    router.put('/global', async (request, response) => {
        const body = readObject(request.body);
        const values = Object.fromEntries(KEYS.filter(key => body[key] !== undefined).map(key => [key, READERS[key]!(body, key)]));

        // ThorMail sends its emails with this workspace, so nobody can choose one that is not theirs.
        const { transactional_workspace_id: workspaceId } = values;
        if (typeof workspaceId === 'string' && workspaceId) {
            const { transactional_workspace_id: current } = await settings.read(['transactional_workspace_id']);
            if (workspaceId !== current && !await workspaces.find(request.user!.userId, workspaceId)) throw new HttpError(400, 'The workspace does not exist');
        }
        // The template must be one that the workspace of these emails can use.
        const saved = await settings.read(['transactional_workspace_id', 'transactional_email_template_id']);
        const sender = values.transactional_workspace_id ?? saved.transactional_workspace_id;
        const templateId = values.transactional_email_template_id !== undefined ? values.transactional_email_template_id : saved.transactional_email_template_id;
        if (typeof templateId === 'number' && (values.transactional_email_template_id !== undefined || values.transactional_workspace_id !== undefined)) {
            if (typeof sender !== 'string' || !sender) throw new HttpError(400, 'settings.template_needs_workspace');
            await templates.find(sender, templateId).catch(() => { throw new HttpError(400, 'settings.template_elsewhere'); });
        }
        await settings.save(values);
        response.json({ success: true });
    });
    router.post('/test-npm', async (request, response) => {
        response.json(await testRegistry(readAddress(readObject(request.body), 'npm_registry') || DEFAULT_NPM_REGISTRY));
    });
    return router;
}

/** How many days the messages and their history are kept. */
export function createRetentionRoutes(settings: SettingsStore): Router {
    const router = Router();
    router.use(requireOwner);

    router.get('/', async (_request, response) => {
        response.json({ retention: (await settings.read(['retention_days'])).retention_days ?? DEFAULT_RETENTION_DAYS });
    });
    router.put('/', async (request, response) => {
        const body = readObject(request.body);
        if (!body.retention) throw new HttpError(400, 'Invalid retention value');
        await settings.save({
            retention_days: readInteger(body, 'retention', { defaultValue: DEFAULT_RETENTION_DAYS, min: MIN_RETENTION_DAYS, max: MAX_RETENTION_DAYS })
        });
        response.json({ success: true });
    });
    return router;
}
