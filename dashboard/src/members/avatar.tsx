import styles from './avatar.module.css';

/** The first letter of the name, because ThorMail has no photos of the people. */
export const Avatar = ({ name, isLarge = false }: { name: string; isLarge?: boolean }) =>
    <span className={styles.avatar} data-large={isLarge || undefined} aria-hidden>{[...name][0]?.toUpperCase()}</span>;
