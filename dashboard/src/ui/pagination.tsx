import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePreferences } from '../preferences.tsx';
import { Button } from './button.tsx';
import styles from './pagination.module.css';

export function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
    const { t, number } = usePreferences();
    if (pages <= 1) return null;
    return (
        <nav className={styles.pagination} aria-label={t('pages.title')}>
            <Button disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label={t('pages.previous')}><ChevronLeft size={18} /></Button>
            <span>{t('pages.current', { page: number(page), pages: number(pages) })}</span>
            <Button disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label={t('pages.next')}><ChevronRight size={18} /></Button>
        </nav>
    );
}
