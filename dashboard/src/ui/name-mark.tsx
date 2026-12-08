import { colorOfName } from './name-color.ts';
import styles from './name-mark.module.css';

/** The first letter of a name on its own colour. */
export const NameMark = ({ name, isSmall = false }: { name: string; isSmall?: boolean }) => (
    <span className={styles.mark} style={{ background: colorOfName(name) }} data-small={isSmall || undefined} aria-hidden>{[...name][0]?.toUpperCase()}</span>
);
