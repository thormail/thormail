import { useState } from 'react';
import { type Condition, createExample } from '../../adapters/rule.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Field } from '../../ui/field.tsx';
import { Notice } from '../../ui/notice.tsx';
import styles from './rules.module.css';

/** The answer can be under the visible part of the dialog. */
const show = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'nearest' });

/** Says if a message would use the rule, before it is saved. */
export function RuleTry({ condition }: { condition: Condition }) {
    const { t, tError } = usePreferences();
    const { api } = useServices();
    const [example, setExample] = useState('');
    const [isBusy, setIsBusy] = useState(false);
    const [answer, setAnswer] = useState<{ question: string; matches?: boolean; error?: unknown }>();
    const { field_path: path, match_value: value } = condition;
    const question = JSON.stringify([condition, example]);
    const isReady = Boolean(path && value && example);

    const run = async () => {
        setIsBusy(true);
        try {
            const { matches } = await api.post<{ matches: boolean }>('/api/adapter-rules/test', { ...condition, sample_payload: createExample(path, example) });
            setAnswer({ question, matches });
        } catch (error) {
            setAnswer({ question, error });
        } finally {
            setIsBusy(false);
        }
    };
    return (
        <div className={styles.try}>
            <Field label={t(path === 'to' ? 'rule.try_recipient' : path === 'subject' ? 'rule.try_subject' : 'rule.try_value')} value={example} onChange={event => setExample(event.target.value)}
                onKeyDown={event => {
                    if (event.key !== 'Enter') return;
                    // Enter would save the rule.
                    event.preventDefault();
                    if (isReady && !isBusy) void run();
                }} />
            <Button isBusy={isBusy} disabled={!isReady} onClick={() => void run()}>{t('rule.try')}</Button>
            {/* An answer is only for what was asked. */}
            {answer?.question === question && (
                <div ref={show}><Notice tone={answer.matches ? 'good' : 'bad'}>{answer.error !== undefined ? tError(answer.error) : t(answer.matches ? 'rule.matches' : 'rule.does_not_match')}</Notice></div>
            )}
        </div>
    );
}
