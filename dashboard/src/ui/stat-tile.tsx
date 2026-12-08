import type { LucideIcon } from 'lucide-react';
import styles from './stat-tile.module.css';

interface StatTileProps {
    Icon: LucideIcon;
    label: string;
    value: string;
    color: string;
    /** Nothing to count: it does not have the colour of an alarm. */
    isEmpty?: boolean;
    isChosen: boolean;
    onClick: () => void;
}

/** A number that is also a filter of the list. */
export const StatTile = ({ Icon, label, value, color, isEmpty = false, isChosen, onClick }: StatTileProps) => (
    <button type="button" className={styles.tile} style={{ color: isEmpty ? 'var(--neutral)' : color }} data-empty={isEmpty || undefined} aria-pressed={isChosen} onClick={onClick}>
        <i aria-hidden><Icon size={20} /></i>
        <span><small>{label}</small><b>{value}</b></span>
    </button>
);
