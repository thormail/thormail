import type { ReactNode } from 'react';
import styles from './chips.module.css';

interface ChipsProps<Value extends string> {
    label: string;
    /** Undefined means all of them. */
    value: Value | undefined;
    allText: string;
    options: { value: Value; text: ReactNode }[];
    onChange: (value: Value | undefined) => void;
}

/** The groups of a gallery. With only one there is nothing to choose. */
export function Chips<Value extends string>({ label, value, allText, options, onChange }: ChipsProps<Value>) {
    if (options.length < 2) return null;
    return (
        <div className={styles.chips} role="group" aria-label={label}>
            <button type="button" aria-pressed={value === undefined} onClick={() => onChange(undefined)}>{allText}</button>
            {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.text}</button>)}
        </div>
    );
}
