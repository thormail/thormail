import { User as UserIcon } from 'lucide-react';
import { Avatar } from '../../members/avatar.tsx';
import { nameOfPerson } from '../../members/member.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServices, useSession } from '../../services.ts';
import { nameOfRole } from '../../session/access.ts';
import type { User } from '../../session/session-store.ts';
import { Field, TextAreaField } from '../../ui/field.tsx';
import { FormCard } from '../../ui/form-card.tsx';
import styles from './profile.module.css';
import { SecurityCard } from './security-card.tsx';

/** The account of the user, which is the same in all the workspaces: who they are, and how they sign in. */
export function Profile() {
    const { t } = usePreferences();
    const { api, sessions } = useServices();
    const user = useSession()?.user;
    if (!user) return null;
    const { email, firstName, birthday, tagline, bio, role, isOwner, workspaceName } = user;
    const name = nameOfPerson(firstName, email);
    const place = isOwner ? t('profile.owner') : role && workspaceName ? t('profile.role_in', { role: nameOfRole(t, role), workspace: workspaceName }) : undefined;
    return (
        <div className={styles.screen}>
            <header className={styles.person}>
                <Avatar name={name} isLarge />
                <div>
                    <h1>{name}</h1>
                    <p>{email}</p>
                    {place && <p>{place}</p>}
                    {tagline && <p className={styles.tagline}>{tagline}</p>}
                </div>
            </header>
            <div className={styles.columns}>
                <FormCard Icon={UserIcon} title={t('profile.about')} subtitle={t('profile.about_text')} values={[firstName, birthday, tagline, bio]} onSave={async values => {
                    const { user: saved } = await api.put<{ user: User }>('/api/auth/profile', values);
                    sessions.update({ user: saved });
                }}>
                    <Field label={t('profile.name')} name="firstName" defaultValue={firstName ?? ''} maxLength={255} autoComplete="given-name" required />
                    <Field isOptional label={t('profile.tagline')} name="tagline" defaultValue={tagline ?? ''} maxLength={255} placeholder={t('profile.tagline_hint')} />
                    <Field isOptional label={t('profile.birthday')} name="birthday" type="date" defaultValue={birthday?.slice(0, 10) ?? ''} autoComplete="bday" />
                    <TextAreaField isOptional label={t('profile.bio')} name="bio" rows={3} defaultValue={bio ?? ''} isProse />
                </FormCard>
                <SecurityCard />
            </div>
        </div>
    );
}
