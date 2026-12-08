import { useId, useState } from 'react';
import type { Role } from '../../members/role.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Field } from '../../ui/field.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useForm } from '../../ui/use-form.ts';
import { RoleChoice } from './role-choice.tsx';
import styles from './users.module.css';

/** A new person starts with the role that gives the least, unless somebody chooses another. */
export function AddDialog({ roles, onClose }: { roles: readonly Role[]; onClose: () => void }) {
    const { t, tError } = usePreferences();
    const { api, queries } = useServices();
    const formId = useId();
    const [roleId, setRoleId] = useState(() => (roles.find(({ preset }) => preset === 'member') ?? roles.at(-1))?.id ?? '');
    const { error, isBusy, onSubmit } = useForm(async ({ email }) => {
        await api.post('/api/members', { email, roleId });
        queries.invalidate(['members']);
        onClose();
    });
    return (
        <Dialog title={t('member.add')} text={t('member.add_text')} onClose={onClose} actions={
            <>
                <Button onClick={onClose}>{t('common.cancel')}</Button>
                <Button type="submit" form={formId} variant="primary" isBusy={isBusy}>{t('member.add')}</Button>
            </>
        }>
            <form id={formId} className={styles.form} onSubmit={event => void onSubmit(event)}>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                <Field label={t('auth.email')} name="email" type="email" maxLength={255} autoComplete="off" data-autofocus required />
                <RoleChoice roles={roles} value={roleId} onChange={setRoleId} />
            </form>
        </Dialog>
    );
}
