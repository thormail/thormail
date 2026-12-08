import type { Adapter } from '../adapters/adapter.ts';
import type { Access } from '../session/access.ts';

interface SystemNotice {
    name: 'no_workers' | 'no_adapters' | 'no_sender';
    /** Where the user can solve it. */
    path: string;
}

/** What is undefined did not arrive yet, so it is not a problem. */
export interface SystemState {
    workers: readonly unknown[] | undefined;
    adapters: readonly Pick<Adapter, 'isConfigured' | 'isActive'>[] | undefined;
    settings: { transactional_workspace_id?: string } | undefined;
}

/** What is missing for ThorMail to work well. The most serious first. */
export function findNotices({ workers, adapters, settings }: SystemState): SystemNotice[] {
    const notices: SystemNotice[] = [];
    if (workers?.length === 0) notices.push({ name: 'no_workers', path: '/workers' });
    if (adapters && !adapters.some(({ isConfigured, isActive }) => isConfigured && isActive)) notices.push({ name: 'no_adapters', path: '/adapters' });
    if (settings && !settings.transactional_workspace_id) notices.push({ name: 'no_sender', path: '/settings?part=system' });
    return notices;
}

/** The notices are about the whole installation, and the server gives its settings only to its owner. */
export const canSolveNotices = ({ can, isOwner }: Access): boolean => isOwner && can('adapters.view');
