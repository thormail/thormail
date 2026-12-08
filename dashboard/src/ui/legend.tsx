import { Dot } from './dot.tsx';
import styles from './legend.module.css';

/** What each colour of a chart is, with its total. */
export function Legend({ items }: { items: { text: string; value: string; color: string }[] }) {
    return <ul className={styles.legend}>{items.map(({ text, value, color }) => <li key={text}><Dot color={color} />{text} <b>{value}</b></li>)}</ul>;
}
