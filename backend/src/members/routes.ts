import type { JsonObject } from '@thormail/shared/json';
import { type Request, Router } from 'express';
import { UUID } from '@thormail/shared/uuid';
import type { Counters } from '../auth/counters.ts';
import { limitAttempts } from '../auth/limit-attempts.ts';
import { readObject, readOption, readText } from '../http/body.ts';
import { HttpError } from '../http/errors.ts';
import { requireOwner, requirePermission, workspaceSession } from '../http/roles.ts';
import { isEmail } from '../messages/message.ts';
import type { Caller, MemberStore, UserStatus } from './member-store.ts';

// `inactive` is not chosen: it comes from removing a person from their last workspace.
const STATUSES: UserStatus[] = ['active', 'suspended'];
const MAX_EMAIL_LENGTH = 255;

function readEmail(body: JsonObject): string {
    const email = readText(body, 'email')?.trim();
    if (!email || email.length > MAX_EMAIL_LENGTH || !isEmail(email)) throw new HttpError(400, 'A valid email is required');
    return email;
}

function readUserId({ params: { userId } }: Request): string {
    if (typeof userId !== 'string' || !UUID.test(userId)) throw new HttpError(404, 'User not found');
    return userId.toLowerCase();
}

function readRoleId(body: JsonObject): string | undefined {
    const { roleId } = body;
    if (roleId === undefined) return undefined;
    if (typeof roleId !== 'string' || !UUID.test(roleId)) throw new HttpError(400, '"roleId" must be the id of a role');
    return roleId.toLowerCase();
}

function callerOf(request: Request): Caller {
    const { workspaceId, userId, isOwner, membership } = workspaceSession(request);
    return { workspaceId, userId, isOwner, permissions: membership.permissions };
}

/** The people of the current workspace, by the permissions of the role. */
export function createMemberRoutes({ members, counters }: { members: MemberStore; counters: Counters }): Router {
    const router = Router();
    router.delete('/:userId/sign-in-methods', requireOwner, async (request, response) => {
        await members.resetSignInMethods(readUserId(request));
        response.json({ success: true });
    });
    router.get('/', requirePermission('users.view'), async (request, response) => {
        response.json(await members.list(workspaceSession(request).workspaceId));
    });
    router.post('/', requirePermission('users.create'), limitAttempts(counters, 'add-member', 10), async (request, response) => {
        const body = readObject(request.body);
        const roleId = readRoleId(body);
        if (!roleId) throw new HttpError(400, 'Email and role are required');
        await members.add(callerOf(request), { email: readEmail(body), roleId });
        response.status(201).json({ success: true, message: 'Member added successfully' });
    });
    router.get('/:userId', requirePermission('users.view'), async (request, response) => {
        response.json(await members.find(callerOf(request), readUserId(request)));
    });
    router.put('/:userId', requirePermission('users.edit'), async (request, response) => {
        const body = readObject(request.body);
        const change = { roleId: readRoleId(body), status: readOption(body, 'status', STATUSES) };
        if (!change.roleId && !change.status) throw new HttpError(400, 'Role or status is required');
        const caller = callerOf(request);
        const userId = readUserId(request);
        // Somebody else changes it, so nobody gives themselves more or locks themselves out by mistake.
        if (userId === caller.userId) throw new HttpError(400, 'members.not_yourself');
        await members.update(caller, userId, change);
        response.json({ success: true, message: 'Member updated successfully' });
    });
    router.delete('/:userId', requirePermission('users.delete'), async (request, response) => {
        const caller = callerOf(request);
        const userId = readUserId(request);
        if (userId === caller.userId) throw new HttpError(400, 'members.not_yourself');
        await members.remove(caller, userId);
        response.json({ success: true, message: 'Member removed successfully' });
    });
    return router;
}
