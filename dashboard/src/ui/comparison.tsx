import { Fragment } from 'react';
import { usePreferences } from '../preferences.tsx';
import styles from './comparison.module.css';
import { chooseTicks } from './ticks.ts';

interface ComparisonProps {
    label: string;
    rows: { key: string; text: string; value: number; color: string }[];
}

/** Compares several numbers with horizontal bars. Each one has its value, so a small bar also says something. */
export function Comparison({ label, rows }: ComparisonProps) {
    const { number } = usePreferences();
    const ticks = chooseTicks(Math.max(...rows.map(({ value }) => value)));
    const end = ticks.at(-1) ?? 1;
    const place = (value: number) => `${value / end * 100}%`;
    return (
        <div className={styles.chart}>
            <div className={styles.grid} aria-hidden>{ticks.map(tick => <i key={tick} style={{ left: place(tick) }}><small>{number(tick)}</small></i>)}</div>
            <dl aria-label={label}>
                {rows.map(({ key, text, value, color }) => (
                    <Fragment key={key}>
                        <dt>{text}</dt>
                        <dd data-empty={value === 0 || undefined}><span style={{ width: place(value), background: color }} /><b>{number(value)}</b></dd>
                    </Fragment>
                ))}
            </dl>
        </div>
    );
}
