import { Menu } from 'lucide-react';
import { Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router';
import { usePreferences } from '../preferences.tsx';
import { Button } from '../ui/button.tsx';
import { CrashGuard } from '../ui/crash-guard.tsx';
import { Loading } from '../ui/loaded.tsx';
import { LanguageButton, ThemeButton } from '../ui/preference-buttons.tsx';
import { useServerData, useServices } from '../services.ts';
import { useAccess } from '../session/access.ts';
import type { User } from '../session/session-store.ts';
import { NoticeMenu } from './notice-menu.tsx';
import { findScreen, menuFor } from './screens.ts';
import styles from './shell.module.css';
import { Sidebar } from './sidebar.tsx';
import { canSolveNotices } from './system-notices.ts';
import { WorkspaceMenu } from './workspace-menu.tsx';

const SMALL_MENU_KEY = 'thormail_small_menu';

/** What every screen has around it. On a phone the menu opens over the screen. */
/** A role can change while the session is open, so what the user can do is read again when the dashboard opens and after changes of people. */
function useFreshUser() {
    const { sessions } = useServices();
    const { data } = useServerData<{ user: User }>('/api/auth/me', { topics: ['members'] });
    useEffect(() => { if (data?.user) sessions.update({ user: data.user }); }, [data, sessions]);
}

export function Shell() {
    useFreshUser();
    const { t } = usePreferences();
    const { pathname } = useLocation();
    const access = useAccess();
    const [isSmall, setIsSmall] = useState(() => localStorage.getItem(SMALL_MENU_KEY) === 'true');
    const [isOpen, setIsOpen] = useState(false);
    const screen = findScreen(menuFor(access), pathname);
    const title = screen ? t(screen.text) : 'ThorMail';
    // Going back is different: there the browser returns to the same place. It is before the screen can look for its own.
    const navigation = useNavigationType();
    useLayoutEffect(() => { if (navigation !== 'POP') window.scrollTo(0, 0); }, [pathname, navigation]);
    useEffect(() => setIsOpen(false), [pathname]);
    useEffect(() => { document.title = `${title} - ThorMail`; }, [title]);

    return (
        <div className={styles.shell}>
            <Sidebar isSmall={isSmall && !isOpen} isOpen={isOpen} onClose={() => setIsOpen(false)} onResize={() => {
                localStorage.setItem(SMALL_MENU_KEY, String(!isSmall));
                setIsSmall(!isSmall);
            }} />
            {isOpen && <div className={styles.cover} onClick={() => setIsOpen(false)} />}
            <div className={styles.content}>
                <header className={styles.header}>
                    <Button variant="quiet" className={styles.open} onClick={() => setIsOpen(true)} aria-label={t('nav.open')}><Menu size={20} /></Button>
                    <p>{title}</p>
                    {canSolveNotices(access) && <NoticeMenu />}
                    <WorkspaceMenu />
                    <LanguageButton />
                    <ThemeButton />
                </header>
                <main><CrashGuard key={pathname}><Suspense fallback={<Loading />}><Outlet /></Suspense></CrashGuard></main>
            </div>
        </div>
    );
}
