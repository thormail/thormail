import type { LucideIcon } from 'lucide-react';
import styles from './choices.module.css';

interface ChoicesProps<Value extends string> {
    legend: string;
    name: string;
    /** With it the user can choose several, and each one is a field of the form with the name `name.value`. */
    isMultiple?: boolean;
    /** In two columns, for short texts. */
    isGrid?: boolean;
    options: { value: Value; text: string; help?: string; Icon?: LucideIcon }[];
    defaultValues: readonly string[];
    onChange?: (value: Value) => void;
}

/** Options that need some words, so a list that opens is not enough. */
export const Choices = <Value extends string>({ legend, name, isMultiple = false, isGrid = false, options, defaultValues, onChange }: ChoicesProps<Value>) => (
    <fieldset className={styles.choices} data-grid={isGrid || undefined}>
        <legend>{legend}</legend>
        {options.map(({ value, text, help, Icon }) => (
            <label key={value}>
                <input type={isMultiple ? 'checkbox' : 'radio'} name={isMultiple ? `${name}.${value}` : name} value={value} defaultChecked={defaultValues.includes(value)} onChange={() => onChange?.(value)} />
                <span><strong>{text}</strong>{help && <small>{help}</small>}</span>
                {Icon && <Icon size={20} aria-hidden />}
            </label>
        ))}
    </fieldset>
);
