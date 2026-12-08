import { Dot } from './dot.tsx';
import styles from './meter.module.css';

interface MeterProps {
    label: string;
    /** What it says at the end of the line, in words or numbers. */
    value: string;
    /** From 0 to 1. */
    part: number;
    color: string;
}

/** One line of a list that compares things: its name, its value and a bar. */
export function Meter({ label, value, part, color }: MeterProps) {
    return (
        <li className={styles.meter}>
            <span><Dot color={color} />{label}</span><b>{value}</b>
            <span className={styles.track}><span style={{ width: `${Math.min(1, part) * 100}%`, background: color }} /></span>
        </li>
    );
}
