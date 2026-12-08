import type { AdapterField } from '@thormail/shared/adapters/types';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatHeaders, groupFields, type Header, inputName, parseHeaders, toOptions } from '../../adapters/adapter.ts';
import { toText } from '../../format.ts';
import { en, type TextKey } from '../../i18n/en.ts';
import { usePreferences } from '../../preferences.tsx';
import { Button } from '../../ui/button.tsx';
import { Field, PasswordField, SelectField, SwitchField, TextAreaField } from '../../ui/field.tsx';
import styles from './adapters.module.css';

const isHeaders = ({ name, type }: AdapterField) => name === 'customHeaders' || type === 'customHeaders';

function HeadersField({ field, saved }: { field: AdapterField; saved: unknown }) {
    const { t } = usePreferences();
    const [headers, setHeaders] = useState(() => parseHeaders(saved).map((header, id) => ({ id, header })));
    const change = (id: number, header: Header) => setHeaders(headers.map(item => item.id === id ? { id, header } : item));
    return (
        <fieldset className={styles.headers}>
            <legend>{field.label}</legend>
            {field.hint && <p>{field.hint}</p>}
            {headers.map(({ id, header: [name, value] }) => (
                <div key={id}>
                    <Field label={t('common.name')} value={name} onChange={event => change(id, [event.target.value, value])} />
                    <Field label={t('common.value')} value={value} onChange={event => change(id, [name, event.target.value])} />
                    <Button variant="quiet" aria-label={t('adapter.remove_header')} title={t('adapter.remove_header')} onClick={() => setHeaders(headers.filter(item => item.id !== id))}><Trash2 size={18} /></Button>
                </div>
            ))}
            <Button onClick={() => setHeaders([...headers, { id: Math.max(-1, ...headers.map(({ id }) => id)) + 1, header: ['', ''] }])}><Plus size={16} aria-hidden />{t('adapter.add_header')}</Button>
            <input type="hidden" name={inputName(field)} value={formatHeaders(headers.map(({ header }) => header))} />
        </fieldset>
    );
}

function CredentialField({ field, saved }: { field: AdapterField; saved: unknown }) {
    if (isHeaders(field)) return <HeadersField field={field} saved={saved} />;

    const { type, label, hint: help, placeholder, required: isRequired = false, options } = field;
    const common = { name: inputName(field), label, help, isOptional: !isRequired };
    if (type === 'boolean') return <SwitchField name={common.name} label={label} help={help} defaultChecked={saved === true || saved === 'true'} />;

    const text = { ...common, defaultValue: toText(saved), required: isRequired };
    if (type === 'select') return <SelectField {...text} options={[...isRequired ? [] : [{ value: '', text: '–' }], ...toOptions(options)]} />;
    if (type === 'textarea' || type === 'json-template') return <TextAreaField {...text} placeholder={placeholder} spellCheck={false} />;
    // The browser must not offer the password of the user here.
    if (type === 'password') return <PasswordField {...text} placeholder={placeholder} autoComplete="new-password" />;
    return <Field {...text} placeholder={placeholder} autoComplete="off" {...type === 'number' ? { type: 'number', step: 'any' } : {}} />;
}

/** The form that the adapter asks for. The names of the groups are words of the adapter, and only the usual ones are translated. */
export function CredentialFields({ fields, saved, isNew }: { fields: AdapterField[]; saved: Record<string, unknown>; isNew: boolean }) {
    const { t } = usePreferences();
    const titleOf = (group: string) => {
        const key = `field_group.${group}`;
        return Object.hasOwn(en, key) ? t(key as TextKey) : group.charAt(0).toUpperCase() + group.slice(1).replaceAll('_', ' ');
    };
    return groupFields(fields).map(([group, list]) => (
        <section key={group} className={styles.fields}>
            {group && <h3>{titleOf(group)}</h3>}
            {list.map(field => <CredentialField key={field.name} field={field} saved={saved[field.name] ?? (isNew ? field.defaultValue : undefined)} />)}
        </section>
    ));
}
