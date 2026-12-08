import { Bell } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAdapters } from '../adapters/use-adapters.ts';
import { usePreferences } from '../preferences.tsx';
import { useServerData } from '../services.ts';
import { Button } from '../ui/button.tsx';
import { useDismiss } from '../ui/use-dismiss.ts';
import styles from './notice-menu.module.css';
import { findNotices } from './system-notices.ts';

/** It is only there when something is missing, so a bell always means something. */
export function NoticeMenu() {
    const { t, number } = usePreferences();
    const [isOpen, setIsOpen] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    const { data: workers } = useServerData<unknown[]>('/api/queue/workers', { topics: ['workers'] });
    const { data: adapters } = useAdapters();
    const { data: settings } = useServerData<{ transactional_workspace_id?: string }>('/api/settings/global', { topics: ['settings'] });
    const notices = findNotices({ workers, adapters, settings });
    useDismiss(isOpen, [box], () => setIsOpen(false));
    if (notices.length === 0) return null;
    const label = t('notice.title', { count: notices.length });
    return (
        <div ref={box} className={styles.notices}>
            <Button variant="quiet" aria-label={label} title={label} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}><Bell size={20} /><b>{number(notices.length)}</b></Button>
            {isOpen && (
                <ul>
                    {notices.map(({ name, path }) => (
                        <li key={name}><Link to={path} onClick={() => setIsOpen(false)}><strong>{t(`notice.${name}`)}</strong><span>{t(`notice_text.${name}`)}</span></Link></li>
                    ))}
                </ul>
            )}
        </div>
    );
}
