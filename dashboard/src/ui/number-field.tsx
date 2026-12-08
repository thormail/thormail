import { useLayoutEffect, useRef, useState } from 'react';
import { readNumber } from '../format.ts';
import { usePreferences } from '../preferences.tsx';
import { Field } from './field.tsx';

interface NumberFieldProps {
    label: string;
    help?: string;
    /** The form gets the number without commas. */
    name: string;
    min: number;
    max?: number;
    hasDecimals?: boolean;
    defaultValue: number | undefined;
    required?: boolean;
}

/** An amount, with its commas. The field of the browser cannot show them. A port or an identifier is not an amount. */
export function NumberField({ label, help, name, min, max = Infinity, hasDecimals = false, defaultValue, required = false }: NumberFieldProps) {
    const { t, number } = usePreferences();
    const input = useRef<HTMLInputElement>(null);
    const format = (value: number) => number(value, { isExact: true });
    const [text, setText] = useState(() => defaultValue === undefined ? '' : format(defaultValue));
    const value = readNumber(text);

    let problem = '';
    if (text && (value === undefined || (!hasDecimals && !Number.isInteger(value)))) problem = t('number.invalid');
    else if (value !== undefined && (value < min || value > max)) problem = Number.isFinite(max) ? t('number.between', { min: format(min), max: format(max) }) : t('number.from', { min: format(min) });
    useLayoutEffect(() => { input.current?.setCustomValidity(problem); }, [problem]);

    return (
        <>
            <Field ref={input} label={label} help={help} inputMode={hasDecimals ? 'decimal' : 'numeric'} autoComplete="off" value={text} required={required}
                onChange={event => setText(event.target.value)} onBlur={() => { if (value !== undefined) setText(format(value)); }} />
            <input type="hidden" name={name} value={value ?? ''} />
        </>
    );
}
