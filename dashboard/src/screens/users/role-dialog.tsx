import type { Permission } from '@thormail/shared/permissions';
import { KeyRound, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { Role } from '../../members/role.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServices, useSession } from '../../services.ts';
import { nameOfRole, useAccess } from '../../session/access.ts';
import { Button } from '../../ui/button.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Field } from '../../ui/field.tsx';
import { IconDisc } from '../../ui/icon-disc.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useForm } from '../../ui/use-form.ts';
import { PermissionTable } from './permission-table.tsx';
import styles from './users.module.css';

const MAX_NAME_LENGTH = 100;

/** Creates a role, or shows and changes one. */
export function RoleDialog({ role, onClose }: { role: Role | undefined; onClose: () => void }) {
    const { t, tError, number } = usePreferences();
    const { api, queries } = useServices();
    const { can } = useAccess();
    const own = useSession()?.user;
    const formId = useId();
    const [permissions, setPermissions] = useState<Permission[]>(role?.permissions ?? ['home.view']);
    const [isDeleting, setIsDeleting] = useState(false);
    const canSave = can(role ? 'roles.edit' : 'roles.create');
    const { error, isBusy, onSubmit } = useForm(async ({ name }) => {
        const body = { name: name?.trim() || null, permissions };
        await (role ? api.put(`/api/roles/${role.id}`, body) : api.post('/api/roles', body));
        queries.invalidate(['members']);
        onClose();
    });

    if (isDeleting && role) {
        return (
            <Confirm Icon={Trash2} title={t('roles.delete')} text={t('roles.delete_text', { name: nameOfRole(t, role) })} action={t('roles.delete')} onClose={() => setIsDeleting(false)}
                onConfirm={async () => {
                    await api.delete(`/api/roles/${role.id}`);
                    queries.invalidate(['members']);
                    onClose();
                }} />
        );
    }
    const canDelete = role && can('roles.delete');
    return (
        <Dialog isWide title={role ? nameOfRole(t, role) : t('roles.create')} text={role ? t('roles.people', { count: number(role.members) }) : t('roles.create_text')}
            lead={<IconDisc Icon={KeyRound} color="var(--accent)" />} onClose={onClose} actions={(canSave || canDelete) && (
                <>
                    {canDelete && <Button variant="danger" className={styles.second} disabled={role.members > 0} title={role.members > 0 ? t('roles.in_use') : undefined} onClick={() => setIsDeleting(true)}><Trash2 size={16} aria-hidden />{t('roles.delete')}</Button>}
                    <Button onClick={onClose}>{t('common.cancel')}</Button>
                    {canSave && <Button type="submit" form={formId} variant="primary" isBusy={isBusy}>{t(role ? 'common.save' : 'roles.create')}</Button>}
                </>
            )}>
            <form id={formId} className={styles.form} onSubmit={event => void onSubmit(event)}>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                <Field label={t('roles.name')} name="name" defaultValue={role?.name ?? ''} maxLength={MAX_NAME_LENGTH} disabled={!canSave}
                        {...role?.preset ? { placeholder: nameOfRole(t, role), isOptional: true } : { required: true }} {...!role && { 'data-autofocus': true }} />
                {role?.id === own?.role?.id && <p className={styles.help}>{t('roles.own_role')}</p>}
                <section>
                    <h3>{t('roles.permissions')}</h3>
                    <p className={styles.help}>{t('roles.permissions_text')}</p>
                    <PermissionTable permissions={permissions} {...canSave && { grantable: own?.permissions, onChange: setPermissions }} />
                </section>
            </form>
        </Dialog>
    );
}
