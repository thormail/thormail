import { ArrowLeft, Briefcase, Globe, Monitor, Smartphone } from 'lucide-react';
import { useDeferredValue, useEffect, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { MessagePreview } from '../../messages/message-preview.tsx';
import { usePreferences } from '../../preferences.tsx';
import { useFreshData, useServerData, useServices } from '../../services.ts';
import { useAccess } from '../../session/access.ts';
import { canChange, createExample, fillTemplate, foldersOf, MAX_NAME_LENGTH, STARTER, type Template, type TemplateDraft } from '../../templates/template.ts';
import { Button } from '../../ui/button.tsx';
import { CodeEditor } from '../../ui/code-editor.tsx';
import { CopyButton } from '../../ui/copy-button.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Choices } from '../../ui/choices.tsx';
import { Field, SwitchField, TextAreaField } from '../../ui/field.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Notice } from '../../ui/notice.tsx';
import { Segments } from '../../ui/segments.tsx';
import { FolderField } from './folder-field.tsx';
import styles from './template-editor.module.css';

const VIEWS = ['preview', 'code', 'details'] as const;

/** The message with data, as the recipient gets it. It is filled in by the same code that sends it. */
function Preview({ draft, example }: { draft: TemplateDraft; example: string }) {
    const { t } = usePreferences();
    const [isPhone, setIsPhone] = useState(false);
    const { subject, content_html: content } = useDeferredValue(draft);
    const data = example || createExample({ subject, content_html: content });
    const filled = data === undefined ? undefined : fillTemplate({ subject, content_html: content }, data);
    return (
        <section className={styles.preview} data-phone={isPhone} aria-label={t('message.preview')}>
            <header>
                <p><strong>{filled?.subject || t('home.no_subject')}</strong></p>
                <Button variant="quiet" aria-pressed={!isPhone} onClick={() => setIsPhone(false)} aria-label={t('template.computer')} title={t('template.computer')}><Monitor size={18} /></Button>
                <Button variant="quiet" aria-pressed={isPhone} onClick={() => setIsPhone(true)} aria-label={t('template.phone')} title={t('template.phone')}><Smartphone size={18} /></Button>
            </header>
            {filled ? <MessagePreview content={filled.content} /> : <Notice>{t('template.wrong_example')}</Notice>}
        </section>
    );
}

interface DetailsProps {
    id: number | undefined;
    /** A saved global template stays global, because other workspaces can use it. */
    isGlobal: boolean;
    /** Only an installation admin makes a template global. */
    canMakeGlobal: boolean;
    draft: TemplateDraft;
    folders: string[];
    example: string;
    onChange: (change: Partial<TemplateDraft>) => void;
    onExample: (example: string) => void;
}

function Details({ id, isGlobal, canMakeGlobal, draft, folders, example, onChange, onExample }: DetailsProps) {
    const { t } = usePreferences();
    return (
        <section className={styles.details} aria-label={t('template_view.details')}>
            <Field label={t('template.name')} value={draft.name} maxLength={MAX_NAME_LENGTH} required onChange={event => onChange({ name: event.target.value })} />
            <Field isOptional label={t('template.subject')} help={t('template.subject_help')} value={draft.subject ?? ''} maxLength={255} onChange={event => onChange({ subject: event.target.value })} />
            <FolderField folders={folders} value={draft.folder ?? ''} onChange={folder => onChange({ folder })} />
            {isGlobal && <p className={styles.scope}>{t('template_scope.global_fixed')}</p>}
            {!isGlobal && canMakeGlobal && (
                <Choices legend={t('template.scope')} name="scope" defaultValues={[draft.scope]} onChange={scope => onChange({ scope })}
                    options={(['workspace', 'global'] as const).map(value => ({ value, text: t(`template_scope.${value}`), help: t(`template_scope.${value}_help`), Icon: value === 'global' ? Globe : Briefcase }))} />
            )}
            <SwitchField label={t('template.active')} help={t('template.active_help')} checked={draft.is_active} onChange={event => onChange({ is_active: event.target.checked })} />
            <TextAreaField label={t('template.example')} help={t('template.example_help')} rows={8} spellCheck={false} value={example || createExample(draft) || ''} onChange={event => onExample(event.target.value)} />
            {id !== undefined && <Field label={t('template.id')} help={t('template.id_help')} value={id} readOnly action={<CopyButton text={String(id)} />} />}
        </section>
    );
}

/** The scope only changes when the user moves the template. */
const withoutScope = ({ scope: _scope, ...rest }: TemplateDraft) => rest;

function Editor({ template, folders }: { template: Template | undefined; folders: string[] }) {
    const { t, tError } = usePreferences();
    const { api, queries } = useServices();
    const navigate = useNavigate();
    const [saved, setSaved] = useState<TemplateDraft>(() => {
        const { name = '', subject = '', content_html = STARTER, folder = '', is_active = true, scope = 'workspace' } = template ?? {};
        return { name, subject, content_html, folder, is_active, scope };
    });
    const [version, setVersion] = useState(template?.updated_at);
    const [draft, setDraft] = useState(saved);
    const [example, setExample] = useState('');
    const [view, setView] = useState<typeof VIEWS[number]>(template ? 'preview' : 'details');
    const [isBusy, setIsBusy] = useState(false);
    const [mistake, setMistake] = useState<string>();
    const access = useAccess();
    const isLocked = template === undefined ? !access.can('templates.create') : !canChange(template, access);
    const isChanged = draft !== saved && JSON.stringify(draft) !== JSON.stringify(saved);

    const save = async () => {
        if (!draft.name.trim()) {
            setView('details');
            setMistake(t('template.name_missing'));
            return;
        }
        setIsBusy(true);
        setMistake(undefined);
        try {
            const { id, updated_at } = template ? await api.put<Template>(`/api/templates/${template.id}`, { ...withoutScope(draft), ...draft.scope !== template.scope && { scope: draft.scope }, updated_at: version }) : await api.post<Template>('/api/templates', draft);
            setSaved(draft);
            setVersion(updated_at);
            queries.invalidate(['templates']);
            if (!template) await navigate(`/templates/${id}`, { replace: true, state: { isSaved: true } });
        } catch (reason) {
            setMistake(tError(reason));
        } finally {
            setIsBusy(false);
        }
    };

    const blocker = useBlocker(({ nextLocation }) => isChanged && !(nextLocation.state as { isSaved?: boolean } | null)?.isSaved);
    useEffect(() => {
        if (!isChanged) return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [isChanged]);

    return (
        <div className={styles.editor} data-view={view} onKeyDown={event => {
            if (event.key !== 's' || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            if ((isChanged || !template) && !isBusy) void save();
        }}>
            <header className={styles.bar}>
                <Link to="/templates" aria-label={t('template.back')} title={t('template.back')}><ArrowLeft size={20} /></Link>
                <h2>{draft.name || t('template.create')}</h2>
                <Segments label={t('message.view')} value={view} options={VIEWS.map(value => ({ value, text: t(`template_view.${value}`) }))} onChange={setView} />
                <Button variant="primary" isBusy={isBusy} disabled={isLocked || (template !== undefined && !isChanged)} onClick={() => void save()}>{t(template && !isChanged ? 'template.saved' : 'common.save')}</Button>
            </header>
            {isLocked && <p className={styles.scope} role="note">{t(template?.scope === 'global' ? 'template_scope.owner_only' : 'errors.no_permission')}</p>}
            {mistake && <Notice>{mistake}</Notice>}
            <div className={styles.panes}>
                {view === 'details' && <Details id={template?.id} isGlobal={template?.scope === 'global'} canMakeGlobal={access.isOwner} draft={draft} folders={folders} example={example} onChange={change => setDraft({ ...draft, ...change })} onExample={setExample} />}
                {view === 'code' && <CodeEditor label={t('template_view.code')} value={draft.content_html ?? ''} onChange={content => setDraft({ ...draft, content_html: content })} />}
                <Preview draft={draft} example={example} />
            </div>
            {blocker.state === 'blocked' && (
                <Dialog title={t('template.leave')} text={t('template.leave_text')} onClose={() => blocker.reset()} actions={
                    <>
                        <Button onClick={() => blocker.reset()}>{t('template.stay')}</Button>
                        <Button variant="danger" onClick={() => blocker.proceed()}>{t('template.leave')}</Button>
                    </>
                } />
            )}
        </div>
    );
}

function SavedTemplate({ id, folders }: { id: string; folders: string[] }) {
    const content = useFreshData<Template>(`/api/templates/${encodeURIComponent(id)}`);
    return <Loaded content={content}>{template => <Editor template={template} folders={folders} />}</Loaded>;
}

export function TemplateEditor() {
    const { id = '' } = useParams();
    const { data: templates = [] } = useServerData<Template[]>('/api/templates', { topics: ['templates'] });
    const folders = foldersOf(templates);
    return id === 'new' ? <Editor template={undefined} folders={folders} /> : <SavedTemplate key={id} id={id} folders={folders} />;
}
