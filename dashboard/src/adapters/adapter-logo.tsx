import type { CSSProperties } from 'react';
import { colorOfName } from '../ui/name-color.ts';
import styles from './adapter-logo.module.css';
import { type Channel, CHANNELS } from './channel.ts';

interface AdapterLogoProps {
    /** The one of the provider, so its connections look the same. */
    name: string;
    channel: Channel;
    isLarge?: boolean;
}

/** The core knows no provider, so the logo comes from its name and from what it sends. */
export function AdapterLogo({ name, channel, isLarge = false }: AdapterLogoProps) {
    const Icon = CHANNELS.find(item => item.channel === channel)?.Icon;
    return (
        <span className={styles.logo} style={{ '--color': colorOfName(name) } as CSSProperties} data-large={isLarge || undefined} aria-hidden>
            {name.charAt(0).toUpperCase()}
            {Icon && <span><Icon size={isLarge ? 16 : 12} /></span>}
        </span>
    );
}
