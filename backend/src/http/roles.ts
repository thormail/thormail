import type { Permission } from '@thormail/shared/permissions';
import type { Request, RequestHandler } from 'express';
import type { Membership, Session } from '../auth/session.ts';
import { HttpError } from './errors.ts';

type WorkspaceSession = Session & { workspaceId: string; membership: Membership };

/** The session of a user who is in a workspace. Use it after the session middleware. */
export function workspaceSession({ user }: Request): WorkspaceSession {
    if (!user?.workspaceId || !user.membership) throw new HttpError(403, 'You are not a member of a workspace');
    return user as WorkspaceSession;
}

/** The answer when the role of the user does not have these permissions. */
export const forbidden = (permissions: readonly Permission[]) => new HttpError(403, 'errors.no_permission', { code: 'forbidden', permissions });

export const can = (session: Session, permission: Permission): boolean => session.membership?.permissions.includes(permission) ?? false;

/** Rejects the users whose role in their current workspace does not have all of these permissions. */
export function requirePermission(...permissions: Permission[]): RequestHandler {
    return (request, _response, next) => {
        const session = workspaceSession(request);
        if (!permissions.every(permission => can(session, permission))) {
            throw forbidden(permissions);
        }
        next();
    };
}

/** For what all the workspaces share, such as installing adapters. No role of a workspace gives it. */
export const requireOwner: RequestHandler = ({ user }, _response, next) => {
    if (!user?.isOwner) throw new HttpError(403, 'errors.owner_only', { code: 'forbidden' });
    next();
};

/** For what several screens read: the home and the queue show the same numbers. */
export function requireAnyPermission(...permissions: Permission[]): RequestHandler {
    return (request, _response, next) => {
        const session = workspaceSession(request);
        if (!permissions.some(permission => can(session, permission))) {
            throw forbidden(permissions);
        }
        next();
    };
}
