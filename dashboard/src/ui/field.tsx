import { Eye, EyeOff } from 'lucide-react';
import { type ComponentProps, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, useId, useState } from 'react';
import { usePreferences } from '../preferences.tsx';
import styles from './field.module.css';
import { Select } from './select.tsx';
import { Switch } from './switch.tsx';

interface Labels {
    label: string;
    /** Help under the field. */
    help?: string | undefined;
    /** The same mark in every form, so nobody fills in what is not needed. */
    isOptional?: boolean | undefined;
}

interface FieldBoxProps extends Labels {
    /** A button inside the field, at the end. */
    action?: ReactNode;
    children: (control: { id: string; 'aria-describedby': string | undefined }) => ReactNode;
}

function FieldBox({ label, help, isOptional = false, action, children }: FieldBoxProps) {
    const id = useId();
    const { t } = usePreferences();
    return (
        <div className={styles.field}>
            <label htmlFor={id}>{label}{isOptional && <span className={styles.optional}>{t('common.optional')}</span>}</label>
            <div className={styles.box}>{children({ id, 'aria-describedby': help ? `${id}-help` : undefined })}{action}</div>
            {help && <p id={`${id}-help`}>{help}</p>}
        </div>
    );
}

type FieldProps = Labels & ComponentProps<'input'> & { action?: ReactNode };

export const Field = ({ label, help, isOptional, action, ...props }: FieldProps) =>
    <FieldBox label={label} help={help} isOptional={isOptional} action={action}>{control => <input {...props} {...control} />}</FieldBox>;

/** For code, unless it is prose. */
export const TextAreaField = ({ label, help, isOptional, isProse = false, ...props }: Labels & TextareaHTMLAttributes<HTMLTextAreaElement> & { isProse?: boolean }) =>
    <FieldBox label={label} help={help} isOptional={isOptional}>{control => <textarea rows={5} {...props} {...control} data-prose={isProse || undefined} />}</FieldBox>;

/** A list of options in a form. Its value goes in the form with its name. */
export const SelectField = <Value extends string>({ label, help, isOptional, ...props }: Labels & Omit<ComponentProps<typeof Select<Value>>, 'label' | 'isInField'>) => (
    <FieldBox label={label} help={help} isOptional={isOptional}>{control => <Select {...props} {...control} label={label} isInField />}</FieldBox>
);

export function PasswordField({ action, ...props }: Omit<FieldProps, 'type'>) {
    const { t } = usePreferences();
    const [isVisible, setIsVisible] = useState(false);
    const text = t(isVisible ? 'auth.hide_password' : 'auth.show_password');
    return (
        <Field {...props} type={isVisible ? 'text' : 'password'} action={
            <>
                <button type="button" aria-label={text} title={text} onClick={() => setIsVisible(!isVisible)}>
                    {isVisible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
                {action}
            </>
        } />
    );
}

/** Something that is on or off. */
export function SwitchField({ label, help, ...props }: Labels & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
    const id = useId();
    return (
        <div className={styles.switch}>
            <div><label htmlFor={id}>{label}</label>{help && <p id={`${id}-help`}>{help}</p>}</div>
            <Switch {...props} id={id} aria-describedby={help ? `${id}-help` : undefined} />
        </div>
    );
}

/** A number between two limits, when the exact value does not matter much. */
export function RangeField({ label, help, defaultValue, ...props }: Labels & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'defaultValue'> & { defaultValue: number }) {
    const id = useId();
    const { number } = usePreferences();
    const [value, setValue] = useState(defaultValue);
    return (
        <div className={styles.field}>
            <div className={styles.row}><label htmlFor={id}>{label}</label><output htmlFor={id}>{number(value)}</output></div>
            <input {...props} id={id} type="range" value={value} onChange={event => setValue(event.target.valueAsNumber)} aria-describedby={help ? `${id}-help` : undefined} />
            {help && <p id={`${id}-help`}>{help}</p>}
        </div>
    );
}
