import { Mail, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import { useAccess } from '../../session/access.ts';
import { canChange, findTemplates, foldersOf, MAX_NAME_LENGTH, type Template, type TemplateScope } from '../../templates/template.ts';
import { Chips } from '../../ui/chips.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Notice } from '../../ui/notice.tsx';
import { SearchField } from '../../ui/search-field.tsx';
import { Segments } from '../../ui/segments.tsx';
import { StatusPanel } from '../../ui/status-panel.tsx';
import { TemplateCard } from './template-card.tsx';
import styles from './templates.module.css';

function Gallery({ templates }: { templates: Template[] }) {
    const { t, tError } = usePreferences();
    const { api, queries } = useServices();
    const navigate = useNavigate();
    const [search, setSearch] = useState('');
    const [folder, setFolder] = useState<string>();
    const [scope, setScope] = useState<TemplateScope | 'all'>('all');
    const [deleting, setDeleting] = useState<Template>();
    const [error, setError] = useState<unknown>();
    const access = useAccess();
    const canCreate = access.can('templates.create');
    const found = findTemplates(templates, search, scope === 'all' ? undefined : scope).filter(template => folder === undefined || template.folder === folder);

    // The list does not have every field, so the copy starts from the whole template.
    const copy = async ({ id, name }: Template) => {
        setError(undefined);
        try {
            const { id: _id, scope: _scope, updated_at: _version, created_at: _created, ...whole } = await api.get<Template & { created_at: string }>(`/api/templates/${id}`);
            const { id: copyId } = await api.post<Template>('/api/templates', { ...whole, name: t('template.copy_name', { name }).slice(0, MAX_NAME_LENGTH), is_active: false });
            queries.invalidate(['templates']);
            await navigate(`/templates/${copyId}`);
        } catch (reason) {
            setError(reason);
        }
    };
    if (templates.length === 0) {
        return (
            <StatusPanel Icon={Mail} color="var(--brand-strong)" title={t('template.empty')} text={t('template.empty_text')}
                value={canCreate && <Link to="/templates/new" className={styles.create}><Plus size={18} aria-hidden />{t('template.create')}</Link>} />
        );
    }
    return (
        <>
            <div className={styles.tools}>
                <SearchField label={t('template.search')} value={search} onChange={setSearch} />
                <Segments label={t('template.scope')} value={scope} options={(['all', 'global', 'workspace'] as const).map(value => ({ value, text: t(`template_scope.${value}`) }))} onChange={setScope} />
                {canCreate && <Link to="/templates/new" className={styles.create}><Plus size={18} aria-hidden />{t('template.create')}</Link>}
            </div>
            <Chips label={t('template.folders')} value={folder} allText={t('template.all')} options={foldersOf(templates).map(value => ({ value, text: value }))} onChange={setFolder} />
            {error !== undefined && <Notice>{tError(error)}</Notice>}
            {found.length === 0 && <p className={styles.none}>{t('template.not_found')}</p>}
            <ul className={styles.gallery}>{found.map(template => <TemplateCard key={template.id} template={template} onCopy={access.can('templates.create') ? () => void copy(template) : undefined} onDelete={canChange(template, access, 'delete') ? () => setDeleting(template) : undefined} />)}</ul>
            {deleting && (
                <Confirm Icon={Trash2} title={t('template.delete')} text={t('template.delete_text', { name: deleting.name })} action={t('template.delete')} onClose={() => setDeleting(undefined)}
                    onConfirm={async () => {
                        await api.delete(`/api/templates/${deleting.id}`);
                        queries.invalidate(['templates']);
                    }} />
            )}
        </>
    );
}

export function Templates() {
    const content = useServerData<Template[]>('/api/templates', { topics: ['templates'] });
    return <div className={styles.screen}><Loaded content={content}>{templates => <Gallery templates={templates} />}</Loaded></div>;
}
