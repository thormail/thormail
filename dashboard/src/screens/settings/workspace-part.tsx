import { Briefcase, KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import { useSwitchWorkspace, type Workspace } from '../../session/use-switch-workspace.ts';
import { Button } from '../../ui/button.tsx';
import { Card } from '../../ui/card.tsx';
import { Columns } from '../../ui/columns.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { CopyButton } from '../../ui/copy-button.tsx';
import { Field, PasswordField } from '../../ui/field.tsx';
import { FormCard } from '../../ui/form-card.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { useAccess } from '../../session/access.ts';
import styles from './settings.module.css';

/** The current workspace: its name, its key, and how to delete it. */
export function WorkspacePart({ workspaceId }: { workspaceId: string }) {
    const { t } = usePreferences();
    const { api, queries, sessions } = useServices();
    const switchTo = useSwitchWorkspace();
    // Only the owner of the installation creates and deletes workspaces.
    const { isOwner } = useAccess();
    const path = `/api/workspace/${workspaceId}`;
    const content = useServerData<Workspace & { api_key: string }>(path, { topics: ['settings'] });
    const { data: workspaces = [] } = useServerData<Workspace[]>('/api/workspace', { topics: ['settings'] });
    const next = workspaces.find(({ id }) => id !== workspaceId);
    const [asking, setAsking] = useState<'key' | 'delete'>();
    return (
        <Loaded content={content}>
            {({ name, permissions, api_key: key }) => {
                const canEdit = permissions.includes('settings.edit');
                return (
                <>
                    <Columns>
                        <FormCard Icon={Briefcase} title={t('settings.workspace')} subtitle={t('settings.workspace_text')} values={name} onSave={canEdit ? async values => {
                            const saved = await api.put<{ name: string }>(path, { name: values.name });
                            sessions.update({ user: { workspaceName: saved.name } });
                            queries.invalidate(['settings']);
                        } : undefined}>
                            <Field label={t('settings.name')} name="name" defaultValue={name} maxLength={255} required />
                        </FormCard>
                        <Card Icon={KeyRound} title={t('settings.key')} subtitle={t('settings.key_text')}>
                            <PasswordField label={t('settings.key')} value={key} readOnly autoComplete="off" action={<CopyButton text={key} />} />
                            {canEdit && <Button className={styles.end} onClick={() => setAsking('key')}><RefreshCw size={16} aria-hidden />{t('settings.new_key')}</Button>}
                        </Card>
                    </Columns>
                    {isOwner && (
                        <Card Icon={Trash2} title={t('settings.delete')} subtitle={t(next ? 'settings.delete_text' : 'settings.last_workspace')}>
                            {next && <Button variant="danger" className={styles.end} onClick={() => setAsking('delete')}>{t('settings.delete')}</Button>}
                        </Card>
                    )}
                    {asking === 'key' && (
                        <Confirm Icon={KeyRound} title={t('settings.new_key')} text={t('settings.new_key_text')} action={t('settings.new_key')} onClose={() => setAsking(undefined)}
                            onConfirm={async () => {
                                await api.post(`${path}/regenerate-key`);
                                queries.invalidate(['settings']);
                            }} />
                    )}
                    {asking === 'delete' && next && (
                        <Confirm Icon={Trash2} title={t('settings.delete')} text={t('settings.delete_confirm', { name })} action={t('settings.delete')} onClose={() => setAsking(undefined)}
                            // The session of a workspace ends with it, so the next one is ready before.
                            onConfirm={() => switchTo(next.id, () => api.delete(path))} />
                    )}
                </>
                );
            }}
        </Loaded>
    );
}
