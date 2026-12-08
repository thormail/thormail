import { Check } from 'lucide-react';
import styles from './steps.module.css';

interface StepsProps<Id extends string> {
    label: string;
    steps: { id: Id; text: string }[];
    value: Id;
    /** The user goes in order, and can only go back. Otherwise every part is open. */
    isGuided: boolean;
    onChange: (id: Id) => void;
}

/** The parts of a long form, so each one is short. */
export function Steps<Id extends string>({ label, steps, value, isGuided, onChange }: StepsProps<Id>) {
    const current = steps.findIndex(({ id }) => id === value);
    return (
        <ol className={styles.steps} data-guided={isGuided || undefined} aria-label={label}>
            {steps.map(({ id, text }, index) => (
                <li key={id}>
                    <button type="button" aria-current={id === value ? 'step' : undefined} disabled={isGuided && index > current} onClick={() => onChange(id)}>
                        {isGuided && <b>{index < current ? <Check size={14} aria-hidden /> : index + 1}</b>}{text}
                    </button>
                </li>
            ))}
        </ol>
    );
}
