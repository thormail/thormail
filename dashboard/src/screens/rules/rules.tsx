import { ArrowDown, ArrowUp, Pencil, Plus, Route } from 'lucide-react';
import { useState } from 'react';
import { type Adapter, listConfigured } from '../../adapters/adapter.ts';
import { moveRule, type Rule } from '../../adapters/rule.ts';
import { useAdapters } from '../../adapters/use-adapters.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Notice } from '../../ui/notice.tsx';
import { StatusPanel } from '../../ui/status-panel.tsx';
import { Switch } from '../../ui/switch.tsx';
import { RuleDialog } from './rule-dialog.tsx';
import { RuleSentence } from './rule-sentence.tsx';
import { useAccess } from '../../session/access.ts';
import styles from './rules.module.css';

interface RuleCardProps {
    rule: Rule;
    place: number;
    count: number;
    isBusy: boolean;
    onMove: (change: -1 | 1) => void;
    onSwitch: () => void;
    onEdit: () => void;
}

function RuleCard({ rule, place, count, isBusy, onMove, onSwitch, onEdit }: RuleCardProps) {
    const { t } = usePreferences();
    const canEdit = useAccess().can('rules.edit');
    return (
        <li className={styles.rule} data-active={rule.is_active}>
            <b className={styles.place}>{place}</b>
            <div className={styles.words}>
                {/* A rule without its own name has the value as name. */}
                {rule.name !== rule.match_value && <strong>{rule.name}</strong>}
                <RuleSentence rule={rule} />
            </div>
            <div className={styles.actions}>
                <Switch checked={rule.is_active} disabled={isBusy || !canEdit} onChange={onSwitch} aria-label={t('rule.active', { name: rule.name })} />
                <Button variant="quiet" disabled={isBusy || !canEdit || place === 1} onClick={() => onMove(-1)} aria-label={t('rule.up_named', { name: rule.name })} title={t('rule.up')}><ArrowUp size={18} /></Button>
                <Button variant="quiet" disabled={isBusy || !canEdit || place === count} onClick={() => onMove(1)} aria-label={t('rule.down_named', { name: rule.name })} title={t('rule.down')}><ArrowDown size={18} /></Button>
                {/* The dialog also shows the rule to somebody who can only read it. */}
                <Button variant="quiet" onClick={onEdit} aria-label={t('rule.edit_named', { name: rule.name })} title={t('rule.edit')}><Pencil size={18} /></Button>
            </div>
        </li>
    );
}

function RuleList({ rules, adapters }: { rules: Rule[]; adapters: Adapter[] }) {
    const { t, tError } = usePreferences();
    const { api, queries } = useServices();
    const [opened, setOpened] = useState<{ rule?: Rule }>();
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<unknown>();
    const change = async (path: string, values: object) => {
        setIsBusy(true);
        setError(undefined);
        try {
            await api.put(`/api/adapter-rules/${path}`, values);
        } catch (reason) {
            setError(reason);
        } finally {
            queries.invalidate(['rules']);
            setIsBusy(false);
        }
    };
    const { can } = useAccess();
    const create = can('rules.create') && <Button variant="primary" onClick={() => setOpened({})}><Plus size={18} aria-hidden />{t('rule.create')}</Button>;
    return (
        <>
            {error !== undefined && <Notice>{tError(error)}</Notice>}
            <header><StatusPanel Icon={Route} color="var(--brand-strong)" title={t('rule.title')} text={t('rule.text')} value={create} /></header>
            <ol className={styles.rules}>
                {rules.map((rule, index) => (
                    <RuleCard key={rule.id} rule={rule} place={index + 1} count={rules.length} isBusy={isBusy} onEdit={() => setOpened({ rule })}
                        onMove={step => void change('order', { ids: moveRule(rules, index, step) })} onSwitch={() => void change(rule.id, { is_active: !rule.is_active })} />
                ))}
                <li className={styles.rest}>{t(rules.length === 0 ? 'rule.empty' : 'rule.rest')}</li>
            </ol>
            {opened && <RuleDialog rule={opened.rule} adapters={adapters} lastPriority={Math.min(0, ...rules.map(({ priority }) => priority))} onClose={() => setOpened(undefined)} />}
        </>
    );
}

/** Which messages go out with which adapters. They are read from the first one to the last one. */
export function Rules() {
    const content = useServerData<{ rules: Rule[] }>('/api/adapter-rules', { topics: ['rules'] });
    // Without the adapters, every adapter of a rule would look disconnected, and saving would keep that.
    const adapters = useAdapters();
    return (
        <div className={styles.screen}>
            <Loaded content={adapters}>{list => <Loaded content={content}>{({ rules }) => <RuleList rules={rules} adapters={listConfigured(list)} />}</Loaded>}</Loaded>
        </div>
    );
}
