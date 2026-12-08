import { type LucideIcon, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { usePreferences } from '../preferences.tsx';
import { useIsLive } from '../services.ts';
import styles from './hero.module.css';

interface HeroPanelProps {
    /** Something needs attention: the title has a warning mark. */
    isAlert?: boolean;
    title: string;
    text: string;
    /** What goes at the right of the title, such as the live mark. */
    aside?: ReactNode;
    children: ReactNode;
}

/** The answer of a screen in words, before its numbers. */
export const HeroPanel = ({ isAlert = false, title, text, aside, children }: HeroPanelProps) => (
    <section className={styles.hero} data-alert={isAlert || undefined}>
        <div className={styles.row}>
            <div><h1>{isAlert && <TriangleAlert size={24} aria-hidden />}{title}</h1><p className={styles.text}>{text}</p></div>
            {aside}
        </div>
        {children}
    </section>
);

/** Says if the screen moves by itself. */
export function LiveMark() {
    const { t } = usePreferences();
    const isConnected = useIsLive();
    return <p role="status" className={styles.live} data-connected={isConnected}>{t(isConnected ? 'live.on' : 'live.off')}</p>;
}

export const HeroTiles = ({ children }: { children: ReactNode }) => <div className={styles.tiles}>{children}</div>;

export const HeroTile = ({ Icon, tone, label, value }: { Icon: LucideIcon; tone: 'plain' | 'good' | 'info' | 'warning'; label: string; value: string | undefined }) =>
    <div className={styles.tile}><span><i data-tone={tone}><Icon size={18} aria-hidden /></i>{label}</span><b>{value ?? '–'}</b></div>;

interface HeroMeterProps {
    label: string;
    value: string;
    /** From 0 to 1. */
    part: number;
    text: string;
}

/** How much of something is used, with a sentence that explains it. */
export const HeroMeter = ({ label, value, part, text }: HeroMeterProps) => (
    <div className={styles.meter}>
        <div><strong>{label}</strong><b>{value}</b></div>
        <div className={styles.track} aria-hidden><span style={{ width: `${Math.min(1, part) * 100}%` }} /></div>
        <p>{text}</p>
    </div>
);
