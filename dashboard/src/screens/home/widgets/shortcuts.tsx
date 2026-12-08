import { Link } from 'react-router';
import { usePreferences } from '../../../preferences.tsx';
import { useAccess } from '../../../session/access.ts';
import { menuFor } from '../../../shell/screens.ts';
import styles from './shortcuts.module.css';

const SHORTCUTS = {
    '/queue': 'shortcuts.queue', '/adapters': 'shortcuts.adapters', '/templates': 'shortcuts.templates',
    '/settings': 'shortcuts.settings', '/developers': 'shortcuts.developers'
} as const;
const hasShortcut = (path: string): path is keyof typeof SHORTCUTS => Object.hasOwn(SHORTCUTS, path);

export function Shortcuts() {
    const { t } = usePreferences();
    return (
        <nav className={styles.shortcuts} aria-label={t('shortcuts.title')}>
            {menuFor(useAccess()).map(({ path, Icon }) => hasShortcut(path) && (
                <Link key={path} to={path} state={path === '/queue' ? { isSearching: true } : undefined}><Icon size={20} aria-hidden />{t(SHORTCUTS[path])}</Link>
            ))}
        </nav>
    );
}
