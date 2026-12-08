import { Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { Adapter } from '../../adapters/adapter.ts';
import { cleanCondition, type Condition, type Rule, SIMPLE_KINDS } from '../../adapters/rule.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Disclosure } from '../../ui/disclosure.tsx';
import { Field } from '../../ui/field.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useForm } from '../../ui/use-form.ts';
import { RuleAdapters } from './rule-adapters.tsx';
import { RuleCondition } from './rule-condition.tsx';
import { RuleSentence } from './rule-sentence.tsx';
import { RuleTry } from './rule-try.tsx';
import { useAccess } from '../../session/access.ts';
import styles from './rules.module.css';

const MAX_NAME_LENGTH = 100;

interface RuleDialogProps {
    /** Without it, a new one. */
    rule: Rule | undefined;
    adapters: Adapter[];
    /** A new rule goes after the others. */
    lastPriority: number;
    onClose: () => void;
}

export function RuleDialog({ rule, adapters, lastPriority, onClose }: RuleDialogProps) {
    const { t, tError } = usePreferences();
    const { api, queries } = useServices();
    const formId = useId();
    const { can } = useAccess();
    const [written, setWritten] = useState<Condition>(() => rule
        ? { field_path: rule.field_path, match_type: rule.match_type, match_value: rule.match_value }
        : { ...SIMPLE_KINDS.domain, match_value: '' });
    const [chosen, setChosen] = useState(rule?.adapters ?? []);
    const [isDeleting, setIsDeleting] = useState(false);
    const condition = cleanCondition(written);
    const isComplete = Boolean(condition.field_path && condition.match_value && chosen.length > 0);

    const { error, isBusy, onSubmit } = useForm(async ({ name = '' }) => {
        // A rule without its own name follows its value.
        const ownName = name.trim() === rule?.match_value ? '' : name.trim();
        const changed = { ...condition, name: ownName || condition.match_value.slice(0, MAX_NAME_LENGTH), adapters: chosen };
        await (rule ? api.put(`/api/adapter-rules/${rule.id}`, changed) : api.post('/api/adapter-rules', { ...changed, priority: lastPriority - 1 }));
        queries.invalidate(['rules']);
        onClose();
    });

    if (isDeleting && rule) {
        return (
            <Confirm Icon={Trash2} title={t('rule.delete')} text={t('rule.delete_text', { name: rule.name })} action={t('rule.delete')} onClose={onClose}
                onConfirm={async () => {
                    await api.delete(`/api/adapter-rules/${rule.id}`);
                    queries.invalidate(['rules']);
                }} />
        );
    }
    return (
        <Dialog title={t(rule ? 'rule.edit' : 'rule.create')} onClose={onClose} actions={
            <>
                <div className={styles.summary}>
                    {isComplete ? <RuleSentence rule={{ ...condition, adapters: chosen }} /> : <p>{t('rule.incomplete')}</p>}
                    {error !== undefined && <Notice>{tError(error)}</Notice>}
                </div>
                {rule && can('rules.delete') && <Button variant="danger" className={styles.first} onClick={() => setIsDeleting(true)}><Trash2 size={16} aria-hidden />{t('rule.delete')}</Button>}
                {can(rule ? 'rules.edit' : 'rules.create') && <Button type="submit" form={formId} variant="primary" isBusy={isBusy} disabled={!isComplete}>{t('common.save')}</Button>}
            </>
        }>
            <form id={formId} className={styles.form} onSubmit={event => void onSubmit(event)}>
                <section><RuleCondition value={written} onChange={setWritten} /></section>
                <section>
                    <h3>{t('rule.who')}</h3>
                    {adapters.length === 0 && chosen.length === 0 ? <p>{t('rule.no_adapters')}</p> : <RuleAdapters adapters={adapters} value={chosen} onChange={setChosen} />}
                </section>
                <Disclosure title={t('rule.more')}>
                    <div className={styles.more}>
                        <RuleTry condition={condition} />
                        <Field isOptional label={t('rule.name')} help={t('rule.name_help')} name="name" maxLength={MAX_NAME_LENGTH} defaultValue={rule?.name === rule?.match_value ? '' : rule?.name} />
                    </div>
                </Disclosure>
            </form>
        </Dialog>
    );
}
