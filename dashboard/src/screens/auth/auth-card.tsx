import { Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { LanguageButton, ThemeButton } from '../../ui/preference-buttons.tsx';
import styles from './auth.module.css';

/** The screens without a session. */
export function AuthCard({ title, text, children }: { title: string; text: string; children: ReactNode }) {
    return (
        <div className={styles.page}>
            <div className={styles.tools}><LanguageButton /><ThemeButton /></div>
            <main className={styles.card}>
                <header>
                    <span className={styles.bolt}><Zap size={36} aria-hidden /></span>
                    <h1>{title}</h1>
                    <p>{text}</p>
                </header>
                {children}
            </main>
        </div>
    );
}
