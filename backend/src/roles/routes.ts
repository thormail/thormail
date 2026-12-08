import { isPermission, type Permission } from '@thormail/shared/permissions';
import { UUID } from '@thormail/shared/uuid';
import { type Request, Router } from 'express';
import { readObject, readText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { requireAnyPermission, requirePermission, workspaceSession } from '../http/roles.ts';
import type { Grantor, RoleChange, RoleStore } from './role-store.ts';

const MAX_NAME_LENGTH = 100;

function readChange(request: Request): RoleChange {
    const body = readObject(request.body);
    const name = readText(body, 'name')?.trim() || null;
    if (name && name.length > MAX_NAME_LENGTH) throw new HttpError(400, 'roles.name_too_long');
    const { permissions } = body;
    if (!Array.isArray(permissions) || !permissions.every(isPermission)) throw new HttpError(400, '"permissions" must be a list of known permissions');
    return { name, permissions: [...new Set<Permission>(permissions)] };
}

function readRoleId({ params: { roleId } }: Request): string {
    if (typeof roleId !== 'string' || !UUID.test(roleId)) throw new HttpError(404, 'roles.not_found');
    return roleId.toLowerCase();
}

function grantorOf(request: Request): Grantor {
    const { workspaceId, membership } = workspaceSession(request);
    return { workspaceId, permissions: membership.permissions };
}

/** The roles of the current workspace. Who chooses a role for a person also reads them. */
export function createRoleRoutes({ roles }: { roles: RoleStore }): Router {
    const router = Router();
    router.get('/', requireAnyPermission('roles.view', 'users.view'), async (request, response) => {
        response.json(await roles.list(workspaceSession(request).workspaceId));
    });
    router.post('/', requirePermission('roles.create'), async (request, response) => {
        response.status(201).json(await roles.create(grantorOf(request), readChange(request)));
    });
    router.put('/:roleId', requirePermission('roles.edit'), async (request, response) => {
        await roles.update(grantorOf(request), readRoleId(request), readChange(request));
        response.json({ success: true });
    });
    router.delete('/:roleId', requirePermission('roles.delete'), async (request, response) => {
        await roles.delete(grantorOf(request), readRoleId(request));
        response.json({ success: true });
    });
    return router;
}
