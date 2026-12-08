import type { Permission } from '@thormail/shared/permissions';
import { Check } from 'lucide-react';
import { ACTIONS, hasAction, SECTION_LIST, togglePermission } from '../../members/permissions.ts';
import { usePreferences } from '../../preferences.tsx';
import styles from './users.module.css';

interface PermissionTableProps {
    permissions: readonly Permission[];
    /** What the user can give: nobody gives a permission that they do not have. Undefined shows it only to read. */
    grantable?: readonly Permission[] | undefined;
    onChange?: (permissions: Permission[]) => void;
}

/** One line for each menu, with what the role can do in it. A screen that only shows information has only "See". */
export function PermissionTable({ permissions, grantable, onChange }: PermissionTableProps) {
    const { t } = usePreferences();
    return (
        <table className={styles.permissions}>
            <thead>
                <tr><th>{t('permission.screen')}</th>{ACTIONS.map(action => <th key={action}>{t(`permission.${action}`)}</th>)}</tr>
            </thead>
            <tbody>
                {SECTION_LIST.map(({ section, Icon, text }) => (
                    <tr key={section}>
                        <th scope="row"><div><Icon size={16} aria-hidden /><span>{t(text)}<small>{t(`permission_help.${section}`)}</small></span></div></th>
                        {ACTIONS.map(action => {
                            // A screen that only shows information has nothing to create, change or delete.
                            if (!hasAction(section, action)) return <td key={action}><span className="only-readers">{t('permission.not_here')}</span></td>;
                            const permission = `${section}.${action}` as Permission;
                            const isOn = permissions.includes(permission);
                            if (!onChange) return <td key={action}>{isOn ? <Check size={16} className={styles.yes} aria-label={t('permission.yes')} /> : <span className="only-readers">{t('permission.no')}</span>}</td>;
                            const isAllowed = grantable?.includes(permission) ?? false;
                            return (
                                <td key={action}>
                                    <input type="checkbox" checked={isOn} disabled={!isAllowed} title={isAllowed ? undefined : t('permission.not_yours')}
                                        aria-label={`${t(text)}: ${t(`permission.${action}`)}`}
                                        onChange={event => onChange(togglePermission(permissions, section, action, event.target.checked))} />
                                </td>
                            );
                        })}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
