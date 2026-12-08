import { ArrowRight } from 'lucide-react';
import { isCommonField, isMatchType, type Rule, shareOut } from '../../adapters/rule.ts';
import { useAdapterName } from '../../adapters/use-adapters.ts';
import { usePreferences } from '../../preferences.tsx';
import styles from './rules.module.css';

/** A rule as a person says it: "If the recipient is from gmail.com, My mailbox". */
export function RuleSentence({ rule }: { rule: Pick<Rule, 'field_path' | 'match_type' | 'match_value' | 'adapters'> }) {
    const { t, percent } = usePreferences();
    const adapterName = useAdapterName();
    const { field_path: path, match_type: type, match_value: value, adapters } = rule;
    const shares = shareOut(adapters);
    return (
        <p className={styles.sentence}>
            <span>{t('rule.if')} {isCommonField(path) ? t(`rule_field.${path}`) : path} {isMatchType(type) ? t(`rule_match.${type}`) : type}</span>
            <mark>{value}</mark>
            <ArrowRight size={16} role="img" aria-label={t('rule.send_with')} />
            {adapters.map(({ adapter }, index) => <mark key={adapter} data-adapter>{adapterName(adapter)}{adapters.length > 1 && ` ${percent(Math.round(shares[index] ?? 0))}`}</mark>)}
        </p>
    );
}
