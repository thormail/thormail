import { ChevronRight, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '../../members/avatar.tsx';
import { findMembers, type Member, nameOfPerson } from '../../members/member.ts';
import type { Role } from '../../members/role.ts';
import { usePreferences } from '../../preferences.tsx';
import type { QueryState } from '../../data/query-cache.ts';
import { useServerData, useSession } from '../../services.ts';
import { nameOfRole, useAccess } from '../../session/access.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { SearchField } from '../../ui/search-field.tsx';
import { Select } from '../../ui/select.tsx';
import { AddDialog } from './add-dialog.tsx';
import { MemberDialog } from './member-dialog.tsx';
import styles from './users.module.css';

const ALL = 'all';

function MemberRow({ member, role, isSelf, onOpen }: { member: Member; role: Role | undefined; isSelf: boolean; onOpen: () => void }) {
    const { t, time } = usePreferences();
    const name = nameOfPerson(member.first_name, member.email);
    return (
        <tr onClick={onOpen}>
            <td>
                {/* The row opens with a click anywhere, and this button is the way for the keyboard. */}
                <button type="button" className={styles.person} onClick={event => { event.stopPropagation(); onOpen(); }}>
                    <Avatar name={name} />
                    <span><strong>{name}{isSelf && <small className={styles.you}>{t('member.you')}</small>}</strong><small>{member.email}</small></span>
                </button>
            </td>
            <td>{role ? nameOfRole(t, role) : ''}</td>
            <td>{member.status === 'suspended' ? <Badge tone="bad">{t('member.blocked')}</Badge> : <Badge tone="good">{t('member.active')}</Badge>}</td>
            <td className={styles.soft}>{time(member.joined_at, { dateStyle: 'medium' })}</td>
            <td className={styles.arrow}><ChevronRight size={18} aria-hidden /></td>
        </tr>
    );
}

/** The people of the workspace, found by name, address or role. */
export function People({ roles }: { roles: QueryState<Role[]> & { retry: () => void } }) {
    const { t, number } = usePreferences();
    const ownId = useSession()?.user.id;
    const { can } = useAccess();
    const content = useServerData<Member[]>('/api/members', { topics: ['members'] });
    const [search, setSearch] = useState('');
    const [roleId, setRoleId] = useState(ALL);
    const [openedId, setOpenedId] = useState<string>();
    const [isAdding, setIsAdding] = useState(false);
    const roleList = roles.data ?? [];
    const opened = content.data?.find(({ id }) => id === openedId);
    return (
        <>
            <div className={styles.tools}>
                <SearchField label={t('member.search')} value={search} onChange={setSearch} />
                <Select label={t('member.filter_role')} value={roleId} onChange={setRoleId}
                    options={[{ value: ALL, text: t('member.all_roles') }, ...roleList.map(role => ({ value: role.id, text: `${nameOfRole(t, role)} (${number(role.members)})` }))]} />
                {can('users.create') && <Button variant="primary" onClick={() => setIsAdding(true)}><UserPlus size={18} aria-hidden />{t('member.add')}</Button>}
            </div>
            <Loaded content={content}>
                {members => {
                    const found = findMembers(members, search).filter(member => roleId === ALL || member.roleId === roleId);
                    return (
                        <section className={styles.table} aria-label={t('people.title')}>
                            {found.length === 0 ? <p className={styles.none}>{t('member.not_found')}</p> : (
                                <table>
                                    <caption>{t(found.length === members.length ? 'member.count' : 'member.count_found', { found: number(found.length), total: number(members.length) })}</caption>
                                    <thead><tr><th>{t('member.person')}</th><th>{t('member.role')}</th><th>{t('member.state')}</th><th>{t('member.joined')}</th><th><span className="only-readers">{t('common.open')}</span></th></tr></thead>
                                    <tbody>
                                        {found.map(member => (
                                            <MemberRow key={member.id} member={member} role={roleList.find(({ id }) => id === member.roleId)} isSelf={member.id === ownId} onOpen={() => setOpenedId(member.id)} />
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </section>
                    );
                }}
            </Loaded>
            {isAdding && <AddDialog roles={roleList} onClose={() => setIsAdding(false)} />}
            {opened && <MemberDialog member={opened} roles={roleList} isSelf={opened.id === ownId} onClose={() => setOpenedId(undefined)} />}
        </>
    );
}
