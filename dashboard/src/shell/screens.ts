import { Code, Cpu, LayoutDashboard, type LucideIcon, Mail, Send, Server, Settings, ShieldAlert, Users } from 'lucide-react';
import type { TextKey } from '../i18n/en.ts';
import type { Permission } from '@thormail/shared/permissions';
import type { Access } from '../session/access.ts';

interface Screen {
    path: string;
    text: TextKey;
    /** Who sees it. The server checks the permissions again. */
    isFor: (access: Access) => boolean;
}

export interface MenuItem extends Screen {
    Icon: LucideIcon;
    screens?: readonly Screen[];
}

const allowedTo = (permission: Permission) => ({ can }: Access) => can(permission);

const ADAPTER_SCREENS: readonly Screen[] = [
    { path: '/adapters', text: 'nav.adapters_own', isFor: allowedTo('adapters.view') },
    { path: '/adapters/repository', text: 'nav.repository', isFor: allowedTo('repository.view') },
    { path: '/adapters/rules', text: 'nav.rules', isFor: allowedTo('rules.view') }
];

const MENU: readonly MenuItem[] = [
    { path: '/', text: 'nav.home', Icon: LayoutDashboard, isFor: allowedTo('home.view') },
    { path: '/queue', text: 'nav.queue', Icon: Send, isFor: allowedTo('queue.view') },
    { path: '/workers', text: 'nav.workers', Icon: Cpu, isFor: allowedTo('workers.view') },
    { path: '/adapters', text: 'nav.adapters', Icon: Server, isFor: access => ADAPTER_SCREENS.some(screen => screen.isFor(access)), screens: ADAPTER_SCREENS },
    { path: '/templates', text: 'nav.templates', Icon: Mail, isFor: allowedTo('templates.view') },
    { path: '/users', text: 'nav.users', Icon: Users, isFor: ({ can }) => can('users.view') || can('roles.view') },
    { path: '/settings', text: 'nav.settings', Icon: Settings, isFor: ({ can, isOwner }) => can('settings.view') || isOwner },
    { path: '/suppression', text: 'nav.suppression', Icon: ShieldAlert, isFor: allowedTo('suppression.view') },
    { path: '/developers', text: 'nav.developers', Icon: Code, isFor: allowedTo('developers.view') }
];

/** It is not in the menu: the user opens it with their own name. */
const PROFILE: Screen = { path: '/profile', text: 'profile.title', isFor: () => true };

/** The menu of the user, with only the screens that they can open. */
export const menuFor = (access: Access): MenuItem[] => MENU.filter(item => item.isFor(access))
    .map(item => item.screens ? { ...item, path: item.screens.find(screen => screen.isFor(access))!.path, screens: item.screens.filter(screen => screen.isFor(access)) } : item);

/** Whether the user can open the screen of an address. */
export const canOpen = (access: Access, path: string): boolean => findScreen(menuFor(access), path) !== undefined;

/** The screen of an address. The most exact one wins. */
export function findScreen(menu: readonly MenuItem[], path: string): Screen | undefined {
    return [...menu.flatMap(item => item.screens ?? [item]), PROFILE]
        .filter(screen => path === screen.path || (screen.path !== '/' && path.startsWith(`${screen.path}/`)))
        .sort((a, b) => b.path.length - a.path.length)[0];
}
