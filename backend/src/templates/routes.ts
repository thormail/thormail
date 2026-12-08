import { isObject, type JsonObject } from '@thormail/shared/json';
import { type Request, Router } from 'express';
import { MAX_INTEGER, readObject, readRequiredText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { requirePermission, workspaceSession } from '../http/roles.ts';
import type { Editor, TemplateContent, TemplateLibrary, TemplateScope } from './template-library.ts';

/** The longest value of each text field, as in the database. */
const TEXTS = { subject: 255, content_html: Infinity, content_text: Infinity, folder: 100 };

/** Reads only the fields that the request has. */
function readChanges(body: JsonObject): Partial<TemplateContent> {
    const changes: Partial<TemplateContent> = {};
    if (body.name !== undefined) changes.name = readRequiredText(body, 'name');
    if (body.is_active !== undefined) changes.is_active = body.is_active === true;
    if (body.editor_type !== undefined) changes.editor_type = readRequiredText(body, 'editor_type', 20);
    for (const [field, maxLength] of Object.entries(TEXTS) as [keyof typeof TEXTS, number][]) {
        if (body[field] !== undefined) changes[field] = body[field] ? readRequiredText(body, field, maxLength) : null;
    }
    for (const field of ['design_json', 'content_json'] as const) {
        const value = body[field];
        if (value === undefined) continue;
        if (value !== null && !isObject(value) && !Array.isArray(value)) throw new HttpError(400, `"${field}" must be an object`);
        changes[field] = value ?? {};
    }
    return changes;
}

/** The `updated_at` of the version that was edited. */
function readVersion({ updated_at: value }: JsonObject): Date | undefined {
    if (value === undefined) return undefined;
    const date = new Date(typeof value === 'string' ? value : NaN);
    if (Number.isNaN(date.getTime())) throw new HttpError(400, '"updated_at" is not a valid date');
    return date;
}

function readId({ params: { id } }: Request): number {
    const number = Number(id);
    if (!Number.isInteger(number) || number < 1 || number > MAX_INTEGER) throw new HttpError(404, 'Template not found');
    return number;
}

const SCOPES: readonly TemplateScope[] = ['global', 'workspace'];

function readScope({ scope }: JsonObject): TemplateScope | undefined {
    if (scope === undefined) return undefined;
    if (!SCOPES.includes(scope as TemplateScope)) throw new HttpError(400, '"scope" must be global or workspace');
    return scope as TemplateScope;
}

function readEditor(request: Request): Editor {
    const { workspaceId, isOwner } = workspaceSession(request);
    return { workspaceId, canChangeGlobal: isOwner };
}

const ownerOnly = () => new HttpError(403, 'templates.owner_only');

/** By the permissions of the role. A global template is for every workspace, so only an installation admin creates or changes one. */
export function createTemplateRoutes(library: TemplateLibrary): Router {
    const router = Router();

    router.get('/', requirePermission('templates.view'), async (request, response) => {
        response.json(await library.list(workspaceSession(request).workspaceId));
    });
    router.get('/:id', requirePermission('templates.view'), async (request, response) => {
        response.json(await library.find(workspaceSession(request).workspaceId, readId(request)));
    });
    router.post('/', requirePermission('templates.create'), async (request, response) => {
        const body = readObject(request.body);
        const editor = readEditor(request);
        const scope = readScope(body) ?? 'workspace';
        if (scope === 'global' && !editor.canChangeGlobal) throw ownerOnly();
        response.status(201).json(await library.create(editor.workspaceId, scope, {
            subject: null, content_html: null, content_text: null, folder: null,
            is_active: true, editor_type: 'CODE', design_json: {}, content_json: {},
            ...readChanges(body),
            name: readRequiredText(body, 'name')
        }));
    });
    router.put('/:id', requirePermission('templates.edit'), async (request, response) => {
        const body = readObject(request.body);
        const changes = readChanges(body);
        const scope = readScope(body);
        if (scope === 'workspace') throw new HttpError(400, 'A global template cannot belong to one workspace: other workspaces can use it');
        if (Object.keys(changes).length === 0 && !scope) throw new HttpError(400, 'No fields to update');
        const editor = readEditor(request);
        if (scope === 'global' && !editor.canChangeGlobal) throw ownerOnly();
        response.json(await library.update(editor, readId(request), changes, { from: readVersion(body), toGlobal: scope === 'global' }));
    });
    router.delete('/:id', requirePermission('templates.delete'), async (request, response) => {
        await library.delete(readEditor(request), readId(request));
        response.json({ message: 'Template deleted successfully' });
    });
    return router;
}
