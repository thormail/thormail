import type { ReactNode } from 'react';
import { usePreferences } from '../preferences.tsx';
import { AdapterLogo } from './adapter-logo.tsx';
import type { Channel } from './channel.ts';
import styles from './product-card.module.css';

interface ProductCardProps {
    name: string;
    channel: Channel;
    /** At the left of the last line. */
    note?: ReactNode;
    /** What the user can do, or its state. */
    children: ReactNode;
    onOpen: () => void;
}

/** A service that can be connected or installed. The whole card is the button. */
export function ProductCard({ name, channel, note, children, onOpen }: ProductCardProps) {
    const { t } = usePreferences();
    return (
        <li>
            <button type="button" className={styles.card} onClick={onOpen}>
                <span className={styles.product}>
                    <AdapterLogo name={name} channel={channel} />
                    <span><strong>{name}</strong><small>{t(`channel.${channel}`)}</small></span>
                </span>
                <span className={styles.text}>{t(`channel.${channel}_text`, { name })}</span>
                <span className={styles.bottom}><small>{note}</small>{children}</span>
            </button>
        </li>
    );
}

export const ProductAction = ({ children }: { children: ReactNode }) => <span className={styles.action}>{children}</span>;
export const Shelf = ({ children }: { children: ReactNode }) => <ul className={styles.shelf}>{children}</ul>;
