import { useServices } from '../services.ts';
import type { Permission } from '@thormail/shared/permissions';
import type { RoleRef } from './session-store.ts';

/** A workspace of the user, with their role in it. The owner has no role: they can do everything. */
export interface Workspace {
    id: string;
    name: string;
    role: RoleRef | null;
    permissions: Permission[];
}

/** Opens another workspace, and all the screens start again with it. */
export function useSwitchWorkspace() {
    const { api, sessions } = useServices();
    /** @param leave The last thing to do with the current workspace. If it fails, the user stays in it. */
    return async (workspaceId: string, leave?: () => Promise<unknown>) => {
        const { token, workspace } = await api.post<{ token: string; workspace: Workspace }>('/api/workspace/switch', { workspaceId });
        await leave?.();
        const { id, name, role, permissions } = workspace;
        sessions.update({ token, user: { workspaceId: id, workspaceName: name, role, permissions } });
    };
}
