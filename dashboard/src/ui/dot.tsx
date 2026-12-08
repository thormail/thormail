import styles from './dot.module.css';

/** The colour of a state or of a series, always next to its name. */
export const Dot = ({ color }: { color: string }) => <span className={styles.dot} style={{ background: color }} aria-hidden />;
