import { Check, ChevronDown, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { findByText } from '../format.ts';
import { usePreferences } from '../preferences.tsx';
import { useServerData, useServices, useSession } from '../services.ts';
import { nameOfRole, useAccess } from '../session/access.ts';
import { useSwitchWorkspace, type Workspace } from '../session/use-switch-workspace.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Field } from '../ui/field.tsx';
import { NameMark } from '../ui/name-mark.tsx';
import { Notice } from '../ui/notice.tsx';
import { SearchField } from '../ui/search-field.tsx';
import { useDismiss } from '../ui/use-dismiss.ts';
import { useForm } from '../ui/use-form.ts';
import styles from './workspace-menu.module.css';

/** With fewer workspaces, they are faster to find by eye. */
const MIN_TO_FILTER = 6;

function WorkspaceList({ currentId, onCreate, onClose }: { currentId: string | null; onCreate: (() => void) | undefined; onClose: () => void }) {
    const { t, tError, number } = usePreferences();
    const switchTo = useSwitchWorkspace();
    const { data: workspaces = [], error: loadError } = useServerData<Workspace[]>('/api/workspace', { topics: ['settings'] });
    const [search, setSearch] = useState('');
    const [switchError, setSwitchError] = useState<unknown>();
    const error = switchError ?? loadError;
    // The current one first, and the others by name, so a long list is easy to read.
    const sorted = workspaces.toSorted((a, b) => Number(b.id === currentId) - Number(a.id === currentId) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const found = findByText(sorted, search, ({ name }) => name);

    const open = async (id: string) => {
        if (id === currentId) return onClose();
        try {
            await switchTo(id);
        } catch (reason) {
            setSwitchError(reason);
        }
    };
    return (
        <div className={styles.menu} role="group" aria-label={t('shell.workspace')}>
            <header><strong>{t('shell.workspaces')}</strong>{workspaces.length > 0 && <small>{number(workspaces.length)}</small>}</header>
            {error !== undefined && <Notice>{tError(error)}</Notice>}
            {workspaces.length >= MIN_TO_FILTER && (
                <form role="search" onSubmit={event => {
                    event.preventDefault();
                    if (search && found[0]) void open(found[0].id);
                }}>
                    <SearchField label={t('shell.find_workspace')} value={search} onChange={setSearch} autoFocus={matchMedia('(pointer: fine)').matches} />
                </form>
            )}
            <ul>
                {found.map(({ id, name, role }) => (
                    <li key={id}>
                        <button type="button" aria-current={id === currentId} onClick={() => void open(id)}>
                            <NameMark name={name} /><span>{name}<small>{role ? nameOfRole(t, role) : t('roles.owner')}</small></span>{id === currentId && <Check size={18} aria-hidden />}
                        </button>
                    </li>
                ))}
            </ul>
            {search && found.length === 0 && <p role="status">{t('shell.no_workspace')}</p>}
            {onCreate && <button type="button" className={styles.create} onClick={onCreate}><i aria-hidden><Plus size={18} /></i>{t('shell.create_workspace')}</button>}
        </div>
    );
}

function CreateWorkspace({ onClose }: { onClose: () => void }) {
    const { t, tError } = usePreferences();
    const { api } = useServices();
    const switchTo = useSwitchWorkspace();
    const { error, isBusy, onSubmit } = useForm(async ({ name }) => {
        const { id } = await api.post<{ id: string }>('/api/workspace', { name });
        await switchTo(id);
    });
    return (
        <Dialog title={t('shell.create_workspace')} text={t('shell.create_workspace_text')} onClose={onClose} actions={
            <>
                <Button onClick={onClose}>{t('common.cancel')}</Button>
                <Button type="submit" form="create-workspace" variant="primary" isBusy={isBusy}>{t('shell.create_workspace')}</Button>
            </>
        }>
            <form id="create-workspace" onSubmit={event => void onSubmit(event)}>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                <Field label={t('shell.workspace_name')} name="name" maxLength={255} data-autofocus required />
            </form>
        </Dialog>
    );
}

export function WorkspaceMenu() {
    const { t } = usePreferences();
    const user = useSession()?.user;
    const [isOpen, setIsOpen] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const canCreate = useAccess().isOwner;

    useDismiss(isOpen, [box], reason => {
        setIsOpen(false);
        if (reason === 'key') button.current?.focus();
    });

    return (
        <div ref={box} className={styles.workspace}>
            <button ref={button} type="button" title={t('shell.workspace')} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
                {user?.workspaceName && <NameMark name={user.workspaceName} isSmall />}<span>{user?.workspaceName}</span><ChevronDown size={14} aria-hidden />
            </button>
            {isOpen && (
                <WorkspaceList currentId={user?.workspaceId ?? null} onClose={() => setIsOpen(false)} onCreate={canCreate ? () => {
                    setIsOpen(false);
                    setIsCreating(true);
                } : undefined} />
            )}
            {isCreating && <CreateWorkspace onClose={() => setIsCreating(false)} />}
        </div>
    );
}
