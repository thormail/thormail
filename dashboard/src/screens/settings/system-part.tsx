import { History, Mail, Package, ShieldCheck } from 'lucide-react';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import type { Workspace } from '../../session/use-switch-workspace.ts';
import type { Template } from '../../templates/template.ts';
import { Columns } from '../../ui/columns.tsx';
import { SelectField } from '../../ui/field.tsx';
import { FormCard } from '../../ui/form-card.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { NumberField } from '../../ui/number-field.tsx';
import { RegistryTest } from './registry-test.tsx';

interface SystemSettings {
    transactional_workspace_id?: string;
    transactional_email_template_id?: number | null;
    npm_registry?: string;
    max_login_attempts?: number;
    account_lockout_duration?: number;
}

/** What is the same for all the workspaces. */
export function SystemPart() {
    const { t } = usePreferences();
    const { api, queries } = useServices();
    const content = useServerData<SystemSettings>('/api/settings/global', { topics: ['settings'] });
    const retention = useServerData<{ retention: number }>('/api/retention', { topics: ['settings'] });
    const { data: workspaces } = useServerData<Workspace[]>('/api/workspace', { topics: ['settings'] });
    const { data: templates } = useServerData<Template[]>('/api/templates', { topics: ['templates'] });
    const save = async (values: Record<string, unknown>) => {
        await api.put('/api/settings/global', values);
        queries.invalidate(['settings']);
    };
    return (
        <Columns>
            <Loaded content={content}>
                {({ transactional_workspace_id: sender = '', transactional_email_template_id: template, npm_registry: registry = '', max_login_attempts: attempts = 5, account_lockout_duration: minutes = 30 }) => (
                    <>
                        {workspaces && templates && (
                            <FormCard Icon={Mail} title={t('settings.own_emails')} subtitle={t('settings.own_emails_text')} values={[sender, template, workspaces, templates.length]} onSave={save}>
                                <SelectField label={t('settings.sender')} name="transactional_workspace_id" defaultValue={sender} options={[
                                    { value: '', text: t('settings.no_sender') },
                                    ...workspaces.map(({ id, name }) => ({ value: id, text: name })),
                                    // It can belong to other people.
                                    ...sender && !workspaces.some(({ id }) => id === sender) ? [{ value: sender, text: t('settings.other_workspace') }] : []
                                ]} />
                                <SelectField label={t('settings.template')} help={t('settings.template_help')} name="transactional_email_template_id" defaultValue={template ? String(template) : ''}
                                    options={[{ value: '', text: t('settings.no_template') }, ...templates.map(({ id, name }) => ({ value: String(id), text: name }))]} />
                            </FormCard>
                        )}
                        <FormCard Icon={ShieldCheck} title={t('settings.access')} subtitle={t('settings.access_text')} values={[attempts, minutes]} onSave={save}>
                            <NumberField label={t('settings.attempts')} name="max_login_attempts" min={1} max={100} defaultValue={attempts} required />
                            <NumberField label={t('settings.lock_minutes')} name="account_lockout_duration" min={1} max={10_080} defaultValue={minutes} required />
                        </FormCard>
                        <FormCard Icon={Package} title={t('settings.registry')} subtitle={t('settings.registry_text')} values={registry} onSave={save}>
                            <RegistryTest defaultValue={registry} />
                        </FormCard>
                    </>
                )}
            </Loaded>
            {retention.data && (
                <FormCard Icon={History} title={t('settings.retention')} subtitle={t('settings.retention_text')} values={retention.data.retention} onSave={async values => {
                    await api.put('/api/retention', values);
                    queries.invalidate(['settings']);
                }}>
                    <NumberField label={t('settings.retention_days')} help={t('settings.retention_help')} name="retention" min={30} max={3_650} defaultValue={retention.data.retention} required />
                </FormCard>
            )}
        </Columns>
    );
}
