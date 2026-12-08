import { ChevronDown, ChevronLeft, ChevronRight, Heart, LogOut, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { REPOSITORY_URL } from '../links.ts';
import { Avatar } from '../members/avatar.tsx';
import { nameOfPerson } from '../members/member.ts';
import { usePreferences } from '../preferences.tsx';
import { useServices, useSession } from '../services.ts';
import { Button } from '../ui/button.tsx';
import { Logo } from '../ui/logo.tsx';
import { accessOf, nameOfRole } from '../session/access.ts';
import { type MenuItem, menuFor } from './screens.ts';
import styles from './sidebar.module.css';

function Group({ item: { path, text, Icon, screens = [] } }: { item: MenuItem }) {
    const { t } = usePreferences();
    const isCurrent = useLocation().pathname.startsWith(path);
    const [isOpen, setIsOpen] = useState(isCurrent);
    return (
        <li>
            <button type="button" className={styles.item} data-current={isCurrent} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
                <Icon size={20} aria-hidden /><span>{t(text)}</span>{isOpen ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
            </button>
            {isOpen && (
                <ul className={styles.group}>
                    {screens.map(screen => <li key={screen.path}><NavLink to={screen.path} end={screen.path === path}>{t(screen.text)}</NavLink></li>)}
                </ul>
            )}
        </li>
    );
}

interface SidebarProps {
    isSmall: boolean;
    onResize: () => void;
    /** Only for phones, where the menu is over the screen. */
    isOpen: boolean;
    onClose: () => void;
}

export function Sidebar({ isSmall, onResize, isOpen, onClose }: SidebarProps) {
    const { t } = usePreferences();
    const { sessions } = useServices();
    const user = useSession()?.user;
    const resizeText = t(isSmall ? 'nav.expand' : 'nav.collapse');
    return (
        <aside className={styles.sidebar} data-small={isSmall} data-open={isOpen}>
            <header>
                <Logo isSmall={isSmall} />
                <Button variant="quiet" className={styles.resize} onClick={onResize} aria-label={resizeText} title={resizeText}>
                    {isSmall ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
                </Button>
                <Button variant="quiet" className={styles.close} onClick={onClose} aria-label={t('nav.close')}><X size={20} /></Button>
            </header>
            <nav aria-label={t('nav.main')}>
                <ul>
                    {menuFor(accessOf(user)).map(item => item.screens && !isSmall
                        ? <Group key={item.path} item={item} />
                        : (
                            <li key={item.path}>
                                <NavLink to={item.path} end={item.path === '/'} className={styles.item} title={isSmall ? t(item.text) : undefined}>
                                    <item.Icon size={20} aria-hidden /><span>{t(item.text)}</span>
                                </NavLink>
                            </li>
                        ))}
                </ul>
            </nav>
            <footer>
                <div className={styles.user}>
                    <NavLink to="/profile" title={t('profile.title')}>
                        <Avatar name={user ? nameOfPerson(user.firstName, user.email) : ''} />
                        <span><strong>{user && nameOfPerson(user.firstName, user.email)}</strong>{(user?.role || user?.isOwner) && <small>{user.role ? nameOfRole(t, user.role) : t('roles.owner')}</small>}</span>
                    </NavLink>
                    <Button variant="quiet" onClick={() => sessions.close()} aria-label={t('auth.sign_out')} title={t('auth.sign_out')}><LogOut size={18} /></Button>
                </div>
                <div className={styles.links}>
                    <a href="https://paypal.me/jodacame" target="_blank" rel="noreferrer"><Heart size={14} aria-hidden />{t('nav.donate')}</a>
                    <a href={REPOSITORY_URL} target="_blank" rel="noreferrer">GitHub</a>
                </div>
            </footer>
        </aside>
    );
}
