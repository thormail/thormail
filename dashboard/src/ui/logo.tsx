import { Zap } from 'lucide-react';
import styles from './logo.module.css';

export function Logo({ isSmall = false }: { isSmall?: boolean }) {
    return (
        <span className={styles.logo}>
            <Zap size={24} aria-hidden={!isSmall} aria-label="ThorMail" />
            {!isSmall && <span>THOR<b>MAIL</b></span>}
        </span>
    );
}
