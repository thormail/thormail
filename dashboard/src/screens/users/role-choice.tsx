import { summarize } from '../../members/permissions.ts';
import type { Role } from '../../members/role.ts';
import { usePreferences } from '../../preferences.tsx';
import { nameOfRole } from '../../session/access.ts';
import { SelectField } from '../../ui/field.tsx';
import { AccessMap } from './access-map.tsx';
import styles from './users.module.css';

/** A role for a person, and what it lets them do: with ten roles, the name alone says little. */
export function RoleChoice({ roles, value, onChange }: { roles: readonly Role[]; value: string; onChange: (roleId: string) => void }) {
    const { t, number } = usePreferences();
    const chosen = roles.find(({ id }) => id === value);
    return (
        <div className={styles.choice}>
            <SelectField label={t('member.role')} value={value} onChange={onChange}
                options={roles.map(role => ({ value: role.id, text: nameOfRole(t, role), detail: t('roles.reach', { count: number(summarize(role.permissions).length) }) }))} />
            {chosen && (
                <section>
                    <h3>{t('access.title')}</h3>
                    <AccessMap permissions={chosen.permissions} />
                </section>
            )}
        </div>
    );
}
