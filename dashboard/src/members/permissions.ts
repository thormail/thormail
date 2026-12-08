import { type Permission, type Section, SECTIONS } from '@thormail/shared/permissions';
import { Code, Cpu, KeyRound, LayoutDashboard, type LucideIcon, Mail, Package, Route, Send, Server, Settings, ShieldAlert, Users } from 'lucide-react';
import type { TextKey } from '../i18n/en.ts';

export const ACTIONS = ['view', 'create', 'edit', 'delete'] as const;
export type Action = typeof ACTIONS[number];

/** The menus in the order of the sidebar, each with what it shows. */
export const SECTION_LIST: readonly { section: Section; Icon: LucideIcon; text: TextKey }[] = [
    { section: 'home', Icon: LayoutDashboard, text: 'nav.home' },
    { section: 'queue', Icon: Send, text: 'nav.queue' },
    { section: 'workers', Icon: Cpu, text: 'nav.workers' },
    { section: 'adapters', Icon: Server, text: 'nav.adapters' },
    { section: 'repository', Icon: Package, text: 'nav.repository' },
    { section: 'rules', Icon: Route, text: 'nav.rules' },
    { section: 'templates', Icon: Mail, text: 'nav.templates' },
    { section: 'users', Icon: Users, text: 'nav.users' },
    { section: 'roles', Icon: KeyRound, text: 'roles.title' },
    { section: 'settings', Icon: Settings, text: 'nav.settings' },
    { section: 'suppression', Icon: ShieldAlert, text: 'nav.suppression' },
    { section: 'developers', Icon: Code, text: 'nav.developers' }
];

export const hasAction = (section: Section, action: Action): boolean => (SECTIONS[section] as readonly string[]).includes(action);

const permissionOf = (section: Section, action: Action) => `${section}.${action}` as Permission;

/**
 * Turns one permission on or off. A screen that the role cannot see cannot be changed either,
 * so the other actions need `view`, and without `view` they go too.
 */
export function togglePermission(permissions: readonly Permission[], section: Section, action: Action, isOn: boolean): Permission[] {
    const chosen = new Set(permissions);
    const affected = !isOn && action === 'view' ? ACTIONS.filter(other => hasAction(section, other)) : [action];
    for (const each of affected) {
        if (isOn) chosen.add(permissionOf(section, each));
        else chosen.delete(permissionOf(section, each));
    }
    if (isOn && hasAction(section, 'view')) chosen.add(permissionOf(section, 'view'));
    return [...chosen];
}

/** The menus that the role reaches, with what it can do in each one. */
export const summarize = (permissions: readonly Permission[]): { section: Section; actions: Action[] }[] =>
    SECTION_LIST.map(({ section }) => ({ section, actions: ACTIONS.filter(action => permissions.includes(permissionOf(section, action))) }))
        .filter(({ actions }) => actions.length > 0);
