import { Ban, ShieldOff, UserMinus } from 'lucide-react';
import { useId, useState } from 'react';
import { Avatar } from '../../members/avatar.tsx';
import { type Member, nameOfPerson } from '../../members/member.ts';
import type { Role } from '../../members/role.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import { nameOfRole, useAccess } from '../../session/access.ts';
import type { RoleName } from '../../session/session-store.ts';
import { Button } from '../../ui/button.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Badge } from '../../ui/badge.tsx';
import { NameMark } from '../../ui/name-mark.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useForm } from '../../ui/use-form.ts';
import { AccessMap } from './access-map.tsx';
import { RoleChoice } from './role-choice.tsx';
import styles from './users.module.css';

interface SharedWorkspace extends RoleName {
    id: string;
    name: string;
    roleName: string | null;
    joined_at: string;
}

interface MemberDialogProps {
    member: Member;
    roles: readonly Role[];
    /** Nobody changes or removes themselves: somebody else does it. */
    isSelf: boolean;
    onClose: () => void;
}

export function MemberDialog({ member, roles, isSelf, onClose }: MemberDialogProps) {
    const { t, tError, time } = usePreferences();
    const { api, queries } = useServices();
    const { can, isOwner } = useAccess();
    const formId = useId();
    const [asking, setAsking] = useState<'block' | 'remove' | 'reset'>();
    const [roleId, setRoleId] = useState(member.roleId);
    const path = `/api/members/${member.id}`;
    const { data } = useServerData<{ workspaces: SharedWorkspace[] }>(path, { topics: ['members'] });
    const name = nameOfPerson(member.first_name, member.email);
    const isBlocked = member.status === 'suspended';
    const canEdit = !isSelf && can('users.edit');
    const change = async (send: Promise<unknown>) => {
        await send;
        queries.invalidate(['members']);
    };
    const { error, isBusy, onSubmit } = useForm(async ({ action }) => {
        await change(api.put(path, action === 'unblock' ? { status: 'active' } : { roleId }));
        onClose();
    });

    if (asking) {
        const send = { block: () => api.put(path, { status: 'suspended' }), remove: () => api.delete(path), reset: () => api.delete(`${path}/sign-in-methods`) }[asking];
        return (
            <Confirm Icon={{ block: Ban, remove: UserMinus, reset: ShieldOff }[asking]} title={t(`member.${asking}`)} text={t(`member.${asking}_text`, { name })} action={t(`member.${asking}`)}
                onClose={() => setAsking(undefined)}
                onConfirm={async () => {
                    await change(send());
                    if (asking === 'remove') onClose();
                }} />
        );
    }
    const canRemove = !isSelf && can('users.delete');
    return (
        <Dialog title={name} text={member.email} lead={<Avatar name={name} />} onClose={onClose}
            aside={isBlocked ? <Badge tone="bad">{t('member.blocked')}</Badge> : <Badge tone="good">{t('member.active')}</Badge>}
            actions={(canEdit || canRemove) && (
                <>
                    {canRemove && <Button variant="danger" className={styles.second} onClick={() => setAsking('remove')}><UserMinus size={16} aria-hidden />{t('member.remove')}</Button>}
                    {canEdit && (isBlocked
                        ? <Button type="submit" form={formId} name="action" value="unblock" isBusy={isBusy}>{t('member.unblock')}</Button>
                        : <Button onClick={() => setAsking('block')}><Ban size={16} aria-hidden />{t('member.block')}</Button>)}
                    {canEdit && <Button type="submit" form={formId} name="action" value="save" variant="primary" isBusy={isBusy} disabled={roleId === member.roleId}>{t('common.save')}</Button>}
                </>
            )}>
            <form id={formId} className={styles.form} onSubmit={event => void onSubmit(event)}>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                {isBlocked && <Notice>{t('member.is_blocked')}</Notice>}
                {(member.tagline || member.bio) && (
                    <div className={styles.about}>{member.tagline && <strong>{member.tagline}</strong>}{member.bio && <p>{member.bio}</p>}</div>
                )}
                {canEdit
                    ? <RoleChoice roles={roles} value={roleId} onChange={setRoleId} />
                    : (
                        <section>
                            <h3>{t('access.title')}</h3>
                            {isSelf && <p className={styles.help}>{t('member.self_text')}</p>}
                            <AccessMap permissions={roles.find(({ id }) => id === member.roleId)?.permissions ?? []} />
                        </section>
                    )}
                {isOwner && (
                    <section className={styles.ownerAction}>
                        <div><h3>{t('member.reset')}</h3><p className={styles.help}>{t('member.reset_help')}</p></div>
                        <Button onClick={() => setAsking('reset')}><ShieldOff size={16} aria-hidden />{t('member.reset')}</Button>
                    </section>
                )}
                <section>
                    <h3>{t('member.workspaces')}</h3>
                    <ul className={styles.places}>
                        {(data?.workspaces ?? []).map(({ id, name: workspace, preset, roleName, joined_at: joined }) => (
                            <li key={id}>
                                <NameMark name={workspace} isSmall />
                                <strong>{workspace}</strong>
                                <span>{nameOfRole(t, { preset, name: roleName })}</span>
                                <small>{t('member.joined_on', { date: time(joined, { dateStyle: 'medium' }) })}</small>
                            </li>
                        ))}
                    </ul>
                </section>
            </form>
        </Dialog>
    );
}
