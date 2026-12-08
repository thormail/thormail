import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconDisc } from './icon-disc.tsx';
import styles from './status-panel.module.css';

interface StatusPanelProps {
    Icon: LucideIcon;
    color: string;
    title: string;
    text?: string | undefined;
    /** For something that is happening now. */
    isActive?: boolean;
    /** A small name with its large value. */
    value?: ReactNode;
}

/** The answer at a glance, before the details. */
export const StatusPanel = ({ Icon, color, title, text, isActive = false, value }: StatusPanelProps) => (
    <div className={styles.panel} role={isActive ? 'status' : undefined}>
        <IconDisc Icon={Icon} color={color} isLarge isActive={isActive} />
        <div className={styles.text}><strong>{title}</strong>{text && <p>{text}</p>}</div>
        {value && <p className={styles.value}>{value}</p>}
    </div>
);
