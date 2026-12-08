import styles from './facts.module.css';

/** What it is, and its value. */
export type Fact = [label: string, value: string];

export function Facts({ facts, isWide = false }: { facts: Fact[]; isWide?: boolean }) {
    return <dl className={isWide ? styles.wide : styles.list}>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
