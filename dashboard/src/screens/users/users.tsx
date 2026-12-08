import { useSearchParams } from 'react-router';
import type { Role } from '../../members/role.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData } from '../../services.ts';
import { useAccess } from '../../session/access.ts';
import { Segments } from '../../ui/segments.tsx';
import { People } from './people.tsx';
import { Roles } from './roles.tsx';
import styles from './users.module.css';

const TABS = ['people', 'roles'] as const;

/** Who works in the workspace, and what each role lets them do. The tab is in the address, so it can be sent to somebody. */
export function Users() {
    const { t } = usePreferences();
    const { can } = useAccess();
    const [search, setSearch] = useSearchParams();
    const roles = useServerData<Role[]>('/api/roles', { topics: ['members'] });
    const tabs = TABS.filter(name => can(name === 'people' ? 'users.view' : 'roles.view'));
    const tab = tabs.find(name => name === search.get('tab')) ?? tabs[0] ?? 'people';
    return (
        <div className={styles.screen}>
            {tabs.length > 1 && (
                <div className={styles.tabs}>
                    <Segments label={t('nav.users')} value={tab} options={tabs.map(value => ({ value, text: t(`${value}.title`) }))}
                        onChange={value => setSearch({ tab: value }, { replace: true })} />
                </div>
            )}
            {tab === 'people' ? <People roles={roles} /> : <Roles roles={roles} />}
        </div>
    );
}
