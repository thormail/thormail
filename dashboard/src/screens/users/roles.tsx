import { ChevronRight, Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { summarize } from '../../members/permissions.ts';
import type { Role } from '../../members/role.ts';
import type { QueryState } from '../../data/query-cache.ts';
import { usePreferences } from '../../preferences.tsx';
import { nameOfRole, useAccess } from '../../session/access.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { AccessLegend, AccessMap } from './access-map.tsx';
import { RoleDialog } from './role-dialog.tsx';
import styles from './users.module.css';

/** The roles of the workspace: the default ones first, then the ones that it created. */
export function Roles({ roles }: { roles: QueryState<Role[]> & { retry: () => void } }) {
    const { t, number } = usePreferences();
    const { can } = useAccess();
    const [opened, setOpened] = useState<Role | 'new'>();
    return (
        <>
            <div className={styles.tools}>
                <div className={styles.intro}><p>{t('roles.intro')}</p><AccessLegend /></div>
                {can('roles.create') && <Button variant="primary" onClick={() => setOpened('new')}><Plus size={18} aria-hidden />{t('roles.create')}</Button>}
            </div>
            <Loaded content={roles}>
                {list => (
                    <ul className={styles.roles}>
                        {list.map(role => (
                            <li key={role.id}>
                                <button type="button" onClick={() => setOpened(role)}>
                                    <span className={styles.roleTop}>
                                        <strong>{nameOfRole(t, role)}</strong>
                                        {role.preset && <Badge>{t('roles.default')}</Badge>}
                                    </span>
                                    <AccessMap permissions={role.permissions} isCompact />
                                    <span className={styles.roleFoot}>
                                        <span><Users size={15} aria-hidden />{t('roles.people', { count: number(role.members) })}</span>
                                        <span>{t('roles.reach', { count: number(summarize(role.permissions).length) })}</span>
                                        <ChevronRight size={18} aria-hidden />
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </Loaded>
            {opened && <RoleDialog role={opened === 'new' ? undefined : opened} onClose={() => setOpened(undefined)} />}
        </>
    );
}
