import { Ban, CircleCheck, Info, MailX, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Card } from '../../ui/card.tsx';
import { Columns } from '../../ui/columns.tsx';
import { Field } from '../../ui/field.tsx';
import { IconDisc } from '../../ui/icon-disc.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Notice } from '../../ui/notice.tsx';
import { StatusPanel } from '../../ui/status-panel.tsx';
import { useForm } from '../../ui/use-form.ts';
import { GrowthCard, type SuppressionStats } from './growth-card.tsx';
import { useAccess } from '../../session/access.ts';
import styles from './suppression.module.css';

/** The only ways to enter the list. A complaint does not add a recipient: the adapter contract says so. */
const WAYS = [{ Icon: MailX, name: 'bounce' }, { Icon: UserPlus, name: 'manual' }] as const;

/** Who never gets a message. The addresses are not saved, only a mark of each one, so they can be checked but not listed. */
export function Suppression() {
    const { t, tError } = usePreferences();
    const { api, queries } = useServices();
    const { isOwner } = useAccess();
    const content = useServerData<SuppressionStats>('/api/suppression/stats', { topics: ['suppression'] });
    const [checked, setChecked] = useState<{ identifier: string; isBlocked: boolean }>();
    const { error, isBusy, onSubmit } = useForm(async ({ identifier: text = '', action }) => {
        // The buttons of the answer are about the address of the answer.
        const identifier = action && checked ? checked.identifier : text.trim();
        if (!action) {
            const { suppressed } = await api.post<{ suppressed: boolean }>('/api/suppression/check', { identifier });
            setChecked({ identifier, isBlocked: suppressed });
            return;
        }
        await (action === 'block' ? api.post('/api/suppression', { identifier }) : api.delete('/api/suppression', { identifier }));
        setChecked({ identifier, isBlocked: action === 'block' });
        queries.invalidate(['suppression']);
    });
    return (
        <Columns>
            <div className={styles.column}>
                <Card Icon={Ban} title={t('suppression.check')} subtitle={t('suppression.check_text')}>
                    <form className={styles.form} onSubmit={event => void onSubmit(event)} onInput={() => setChecked(undefined)}>
                        <div className={styles.line}>
                            <Field label={t('suppression.address')} name="identifier" placeholder="ana@example.com" autoComplete="off" required />
                            <Button type="submit" variant="primary" isBusy={isBusy}>{t('suppression.look')}</Button>
                        </div>
                        {error !== undefined && <Notice>{tError(error)}</Notice>}
                        {checked && (
                            <div className={styles.answer} role="status">
                                <StatusPanel Icon={checked.isBlocked ? Ban : CircleCheck} color={checked.isBlocked ? 'var(--bad)' : 'var(--good)'} title={checked.identifier}
                                    text={t(checked.isBlocked ? 'suppression.blocked' : 'suppression.free')}
                                    // The list is for every workspace, so only an installation admin changes it.
                                    value={isOwner && <Button type="submit" name="action" value={checked.isBlocked ? 'allow' : 'block'} isBusy={isBusy}>{t(checked.isBlocked ? 'suppression.allow' : 'suppression.block')}</Button>} />
                            </div>
                        )}
                    </form>
                </Card>
                <Card Icon={Info} title={t('suppression.how')} subtitle={t('suppression.how_subtitle')}>
                    <ul className={styles.ways}>
                        {WAYS.map(({ Icon, name }) => <li key={name}><IconDisc Icon={Icon} color="var(--accent)" /><p><strong>{t(`suppression.way_${name}`)}</strong>{t(`suppression.way_${name}_text`)}</p></li>)}
                    </ul>
                </Card>
            </div>
            <Loaded content={content}>{stats => <GrowthCard stats={stats} />}</Loaded>
        </Columns>
    );
}
