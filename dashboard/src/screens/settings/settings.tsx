import { useSearchParams } from 'react-router';
import { usePreferences } from '../../preferences.tsx';
import { useSession } from '../../services.ts';
import { useAccess } from '../../session/access.ts';
import { Segments } from '../../ui/segments.tsx';
import { AlertsPart } from './alerts-part.tsx';
import styles from './settings.module.css';
import { SystemPart } from './system-part.tsx';
import { WorkspacePart } from './workspace-part.tsx';

const PARTS = ['workspace', 'system', 'alerts'] as const;

/** The part is in the address, so it can be opened again or sent to somebody. */
export function Settings() {
    const { t } = usePreferences();
    const workspaceId = useSession()?.user.workspaceId;
    const [search, setSearch] = useSearchParams();
    const { can, isOwner } = useAccess();
    // The settings of the workspace come from its role, and the others are for the whole installation.
    const parts = PARTS.filter(name => name === 'workspace' ? can('settings.view') : isOwner);
    const part = parts.find(name => name === search.get('part')) ?? parts[0] ?? 'workspace';
    return (
        <div className={styles.screen}>
            {parts.length > 1 && <Segments label={t('nav.settings')} value={part} options={parts.map(value => ({ value, text: t(`settings_part.${value}`) }))} onChange={value => setSearch({ part: value }, { replace: true })} />}
            {part === 'workspace' && workspaceId && <WorkspacePart workspaceId={workspaceId} />}
            {part === 'system' && <SystemPart />}
            {part === 'alerts' && <AlertsPart />}
        </div>
    );
}
