import { ChartLine, HeartPulse, Plug, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { type Adapter, type AdapterState, listAvailable, listConfigured, nameOf, stateOf } from '../../adapters/adapter.ts';
import { AdapterLogo } from '../../adapters/adapter-logo.tsx';
import { findChannel } from '../../adapters/channel.ts';
import { useAdapters } from '../../adapters/use-adapters.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Badge, type Tone } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Card } from '../../ui/card.tsx';
import { Facts } from '../../ui/facts.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { StatusPanel } from '../../ui/status-panel.tsx';
import { useAccess } from '../../session/access.ts';
import styles from './adapters.module.css';
import { ConfigurationDialog } from './configuration-dialog.tsx';
import { ConnectDialog } from './connect-dialog.tsx';
import { ResultsDialog } from './results-dialog.tsx';

const TONES: Record<AdapterState, Tone> = { active: 'good', paused: 'neutral', full: 'warning', failing: 'bad' };
type Action = 'configure' | 'results' | 'reset';

function ConfiguredCard({ adapter, onOpen }: { adapter: Adapter; onOpen: (action: Action) => void }) {
    const { t, number, percent } = usePreferences();
    const { name, customName, type, healthScore, monthlyQuota, quotaUsage } = adapter;
    const state = stateOf(adapter);
    const channel = findChannel([type ?? 'email']);
    const kind = t(`channel.${channel}`);
    const canEdit = useAccess().can('adapters.edit');
    return (
        <Card lead={<AdapterLogo name={name} channel={channel} />} title={nameOf(adapter)} subtitle={customName ? `${name} · ${kind}` : kind} aside={<Badge tone={TONES[state]}>{t(`adapter_state.${state}`)}</Badge>}>
            {state !== 'active' && <p>{t(`adapter_state.${state}_text`)}</p>}
            <Facts isWide facts={[
                [t('adapter.health'), percent(healthScore)],
                [t('adapter.month'), monthlyQuota > 0 ? `${number(quotaUsage)} / ${number(monthlyQuota)}` : number(quotaUsage)]
            ]} />
            <div className={styles.buttons}>
                <Button onClick={() => onOpen('configure')}><Settings2 size={16} aria-hidden />{t('adapter.configure')}</Button>
                <Button variant="quiet" onClick={() => onOpen('results')}><ChartLine size={16} aria-hidden />{t('adapter.results')}</Button>
                {healthScore < 100 && canEdit && <Button variant="quiet" onClick={() => onOpen('reset')}><HeartPulse size={16} aria-hidden />{t('adapter.reset')}</Button>}
            </div>
        </Card>
    );
}

export function Adapters() {
    const { t } = usePreferences();
    const content = useAdapters();
    const [opened, setOpened] = useState<{ adapter: Adapter; action: Action }>();
    const [isChoosing, setIsChoosing] = useState(false);
    const { api, queries } = useServices();
    const connect = useAccess().can('adapters.create') && <Button variant="primary" onClick={() => setIsChoosing(true)}><Plug size={16} aria-hidden />{t('adapter.connect_short')}</Button>;
    const close = () => setOpened(undefined);
    return (
        <div className={styles.adapters}>
            <Loaded content={content}>
                {adapters => {
                    const configured = listConfigured(adapters);
                    return (
                        <>
                            {configured.length === 0
                                ? <StatusPanel Icon={Plug} color="var(--brand-strong)" title={t('adapter.first')} text={t('adapter.empty')} value={connect} />
                                : (
                                    <>
                                        <div className={styles.tools}><p>{t('adapter.page_text')}</p>{connect}</div>
                                        <div className={styles.cards}>{configured.map(adapter => <ConfiguredCard key={adapter.identifier} adapter={adapter} onOpen={action => setOpened({ adapter, action })} />)}</div>
                                    </>
                                )}
                            {isChoosing && <ConnectDialog adapters={listAvailable(adapters)} onClose={() => setIsChoosing(false)} onChoose={adapter => {
                                setIsChoosing(false);
                                setOpened({ adapter, action: 'configure' });
                            }} />}
                        </>
                    );
                }}
            </Loaded>
            {opened?.action === 'configure' && <ConfigurationDialog adapter={opened.adapter} onClose={close} />}
            {opened?.action === 'results' && <ResultsDialog adapter={opened.adapter} onClose={close} />}
            {opened?.action === 'reset' && (
                <Confirm Icon={HeartPulse} isDangerous={false} title={t('adapter.reset')} text={t('adapter.reset_text', { name: nameOf(opened.adapter) })} action={t('adapter.reset')} onClose={close}
                    onConfirm={async () => {
                        await api.post('/api/workspace/config/reset-health', { identifier: opened.adapter.identifier });
                        queries.invalidate(['adapters']);
                    }} />
            )}
        </div>
    );
}
