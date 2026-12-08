import type { Permission, Preset } from '@thormail/shared/permissions';

/** A role of the workspace, with how many people have it. */
export interface Role {
    id: string;
    preset: Preset | null;
    /** Null for a default role that keeps its translated name. */
    name: string | null;
    permissions: Permission[];
    members: number;
}
