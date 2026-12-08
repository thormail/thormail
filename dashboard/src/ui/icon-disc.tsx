import type { LucideIcon } from 'lucide-react';
import styles from './icon-disc.module.css';

interface IconDiscProps {
    Icon: LucideIcon;
    color: string;
    isLarge?: boolean;
    /** For something that is happening now. */
    isActive?: boolean;
    /** With soft rings around it, for the centre of a dialog. */
    isLit?: boolean;
}

/** An icon in a circle with a soft tint of its colour. */
export const IconDisc = ({ Icon, color, isLarge = false, isActive = false, isLit = false }: IconDiscProps) => (
    <span className={styles.disc} style={{ color }} data-large={isLarge || undefined} data-active={isActive || undefined} data-lit={isLit || undefined} aria-hidden><Icon size={isLarge ? 28 : 18} /></span>
);
