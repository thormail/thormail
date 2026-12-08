/**
 * What a role of a workspace can do, for each menu of the dashboard: see it, and create, edit or delete in it.
 * The server checks the same names, so the menu only hides what the server already refuses. A screen that only shows
 * information has only `view`. What all the workspaces share, such as installing adapters, and creating or deleting a
 * workspace, is only for the owner of the installation, who can do everything everywhere.
 */
export const SECTIONS = {
    home: ['view'],
    queue: ['view', 'edit', 'delete'],
    workers: ['view'],
    adapters: ['view', 'create', 'edit', 'delete'],
    repository: ['view'],
    rules: ['view', 'create', 'edit', 'delete'],
    templates: ['view', 'create', 'edit', 'delete'],
    users: ['view', 'create', 'edit', 'delete'],
    roles: ['view', 'create', 'edit', 'delete'],
    settings: ['view', 'edit'],
    // The list is the same for every workspace, so adding or removing an address is for an installation admin.
    suppression: ['view'],
    developers: ['view']
} as const;

export type Section = keyof typeof SECTIONS;
export type Permission = { [Name in Section]: `${Name}.${typeof SECTIONS[Name][number]}` }[Section];

export const ALL_PERMISSIONS: readonly Permission[] = Object.entries(SECTIONS)
    .flatMap(([section, actions]) => actions.map(action => `${section}.${action}` as Permission));

const KNOWN = new Set<string>(ALL_PERMISSIONS);
export const isPermission = (name: unknown): name is Permission => typeof name === 'string' && KNOWN.has(name);

/** The roles that every workspace starts with. They can be changed, like the ones that a workspace creates. */
export const PRESETS = ['admin', 'manager', 'member'] as const;
export type Preset = typeof PRESETS[number];

const isAboutPeople = (name: Permission) => name.startsWith('users.') || name.startsWith('roles.');

/** The manager can do what the admin of the older versions could do, and the member the same as before. */
export const PRESET_PERMISSIONS: Record<Preset, readonly Permission[]> = {
    admin: ALL_PERMISSIONS,
    manager: ALL_PERMISSIONS.filter(name => !isAboutPeople(name)),
    member: ['home.view', 'queue.view', 'queue.edit', 'workers.view', 'developers.view']
};

/** The permissions saved for a role. Names that this version does not know are ignored. */
export const permissionsOf = (saved: readonly string[]): Permission[] => saved.filter(isPermission);
