import { AtSign, SlidersHorizontal, Type, User } from 'lucide-react';
import { useState } from 'react';
import { cleanCondition, COMMON_FIELDS, type Condition, findKind, isCommonField, MATCH_TYPES, RULE_KINDS, type RuleKind, SIMPLE_KINDS } from '../../adapters/rule.ts';
import { usePreferences } from '../../preferences.tsx';
import { Choices } from '../../ui/choices.tsx';
import { Field, SelectField } from '../../ui/field.tsx';
import styles from './rules.module.css';

const ICONS = { domain: AtSign, person: User, subject: Type, other: SlidersHorizontal };
const OTHER = 'other';
const FREE_START = { field_path: 'to', match_type: 'contains' };

interface RuleConditionProps {
    value: Condition;
    onChange: (value: Condition) => void;
}

/** Any field and any comparison, for who knows what the application sends. */
function FreeCondition({ value, onChange }: RuleConditionProps) {
    const { t } = usePreferences();
    // Not from the text: the field would disappear while somebody writes `to`.
    const [isCommon, setIsCommon] = useState(() => isCommonField(value.field_path));
    const chooseField = (field: string) => {
        setIsCommon(field !== OTHER);
        onChange({ ...value, field_path: field === OTHER ? '' : field });
    };
    return (
        <div className={styles.condition}>
            <SelectField label={t('rule.field')} value={isCommon ? value.field_path : OTHER} onChange={chooseField}
                options={[...COMMON_FIELDS.map(field => ({ value: field as string, text: t(`rule_field.${field}`) })), { value: OTHER, text: t('rule_field.other') }]} />
            <SelectField label={t('rule.match')} value={value.match_type} onChange={matchType => onChange({ ...value, match_type: matchType })}
                options={MATCH_TYPES.map(type => ({ value: type, text: t(`rule_match.${type}`) }))} />
            {!isCommon && <Field label={t('rule.path')} help={t('rule.path_help')} placeholder="data.country" value={value.field_path} onChange={event => onChange({ ...value, field_path: event.target.value })} required />}
        </div>
    );
}

/** Which messages. The usual cases only ask for one thing. */
export function RuleCondition({ value, onChange }: RuleConditionProps) {
    const { t } = usePreferences();
    const [kind, setKind] = useState(() => findKind(value));
    const choose = (next: RuleKind) => {
        setKind(next);
        onChange({ ...next === 'other' ? FREE_START : SIMPLE_KINDS[next], match_value: '' });
    };
    return (
        <>
            <Choices legend={t('rule.which')} name="kind" isGrid defaultValues={[kind]} onChange={choose}
                options={RULE_KINDS.map(option => ({ value: option, text: t(`rule_kind.${option}`), help: t(`rule_kind_help.${option}`), Icon: ICONS[option] }))} />
            {kind === 'other' && <FreeCondition value={value} onChange={onChange} />}
            <Field label={t(`rule_value.${kind}`)} placeholder={t(`rule_example.${kind}`)} value={value.match_value} onChange={event => onChange({ ...value, match_value: event.target.value })} onBlur={() => onChange(cleanCondition(value))} required />
        </>
    );
}
