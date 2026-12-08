import type { LucideIcon } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import styles from './card.module.css';

interface CardProps {
    Icon?: LucideIcon;
    /** A picture in the place of the icon. */
    lead?: ReactNode;
    title: string;
    /** What the card shows, in plain words and 10 words at most. */
    subtitle?: string;
    /** What goes at the end of the header. */
    aside?: ReactNode;
    children?: ReactNode;
}

export function Card({ Icon, lead, title, subtitle, aside, children }: CardProps) {
    const titleId = useId();
    return (
        <section className={styles.card} aria-labelledby={titleId}>
            <header>
                {lead ?? (Icon && <Icon size={20} aria-hidden />)}
                <div className={styles.title}>
                    <h2 id={titleId}>{title}</h2>
                    {subtitle && <p>{subtitle}</p>}
                </div>
                {aside}
            </header>
            {children && <div className={styles.body}>{children}</div>}
        </section>
    );
}
