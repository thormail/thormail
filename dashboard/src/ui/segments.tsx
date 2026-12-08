import styles from './segments.module.css';

interface SegmentsProps<Value extends string> {
    label: string;
    value: Value;
    options: { value: Value; text: string }[];
    onChange: (value: Value) => void;
}

/** A few ways to see the same thing, all of them visible. */
export function Segments<Value extends string>({ label, value, options, onChange }: SegmentsProps<Value>) {
    return (
        <div className={styles.segments} role="group" aria-label={label}>
            {options.map(option => <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.text}</button>)}
        </div>
    );
}
