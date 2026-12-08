import type { QueueReport } from '@thormail/shared/reports';
import { ChartNoAxesColumn, CircleHelp, Inbox, Plug } from 'lucide-react';
import { Link } from 'react-router';
import { groupOf, STATUS_GROUPS, type StatusGroup } from '../../messages/message.ts';
import { STATUS_ICONS } from '../../messages/status-icons.ts';
import { describeEvent, describeStatus } from '../../messages/status.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData } from '../../services.ts';
import { useAccess } from '../../session/access.ts';
import { Card } from '../../ui/card.tsx';
import { Comparison } from '../../ui/comparison.tsx';
import { Dot } from '../../ui/dot.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Notice } from '../../ui/notice.tsx';
import { StatTile } from '../../ui/stat-tile.tsx';
import styles from './overview.module.css';

interface AdapterReport {
    summary: Record<'active' | 'paused' | 'quota_exhausted' | 'degraded', number>;
    workspaceStatus: string;
}

export const GROUPS = Object.keys(STATUS_GROUPS) as StatusGroup[];
const ADAPTER_COLORS = { active: 'var(--good)', paused: 'var(--neutral)', quota_exhausted: 'var(--bad)', degraded: 'var(--warning)' };
const ADAPTER_STATES = Object.keys(ADAPTER_COLORS) as (keyof typeof ADAPTER_COLORS)[];
/** In the order of the life of a message. The others are there only when they have messages. */
const STATUSES = ['pending', 'processing', 'completed', 'delivered', 'opened', 'clicked', 'failed', 'bounced', 'rejected', 'complained', 'suppressed', 'discarded'];
const MAIN_STATUSES = new Set(['pending', 'completed', 'delivered', 'opened', 'failed', 'bounced', 'discarded']);

const useAdapterReport = () => useServerData<AdapterReport>('/api/queue/adapters-status', { topics: ['adapters'] });
const useCanOpenAdapters = () => useAccess().can('adapters.view');

export const countOf = (counts: QueueReport | undefined, group: StatusGroup | undefined) => counts?.[group === undefined ? 'total' : group === 'success' ? 'completed' : group];

/** Says why messages wait when the reason is an adapter. */
export function AdapterWarning() {
    const { t } = usePreferences();
    const canOpen = useCanOpenAdapters();
    const { data } = useAdapterReport();
    if (data?.workspaceStatus !== 'no_adapters' && data?.workspaceStatus !== 'critical') return null;
    return <Notice action={canOpen && <Link to="/adapters">{t('queue.open_adapters')}</Link>}>{t(`queue.${data.workspaceStatus}`)}</Notice>;
}

/** Each number is also a filter. */
function StatusTiles({ counts, value, onChange }: { counts: QueueReport | undefined; value: StatusGroup | undefined; onChange: (group: StatusGroup | undefined) => void }) {
    const { t, number } = usePreferences();
    const isEmpty = (group: StatusGroup) => countOf(counts, group) === 0;
    const show = (group: StatusGroup | undefined) => {
        const count = countOf(counts, group);
        return count === undefined ? '–' : number(count);
    };
    return (
        <div className={styles.tiles} role="group" aria-label={t('queue.status')}>
            <StatTile Icon={Inbox} label={t('queue.all')} value={show(undefined)} color="var(--text)" isChosen={value === undefined} onClick={() => onChange(undefined)} />
            {GROUPS.map(group => {
                const { text, color } = describeStatus(group);
                return <StatTile key={group} Icon={STATUS_ICONS[group] ?? CircleHelp} label={text ? t(text) : group} value={show(group)} color={color} isEmpty={isEmpty(group)} isChosen={value === group} onClick={() => onChange(value === group ? undefined : group)} />;
            })}
        </div>
    );
}

function AdapterSummary() {
    const { t, number } = usePreferences();
    const canOpen = useCanOpenAdapters();
    const report = useAdapterReport();
    return (
        <Card Icon={Plug} title={t('queue.adapters')} aside={canOpen && <Link to="/adapters">{t('queue.see')}</Link>}>
            <Loaded content={report}>
                {({ summary }) => (
                    <dl className={styles.adapters}>
                        {ADAPTER_STATES.map(state => (
                            <div key={state} data-empty={summary[state] === 0 || undefined}><dt><Dot color={summary[state] === 0 ? 'var(--neutral)' : ADAPTER_COLORS[state]} />{t(`queue.adapters_${state}`)}</dt><dd>{number(summary[state])}</dd></div>
                        ))}
                    </dl>
                )}
            </Loaded>
        </Card>
    );
}

/** What the tiles cannot say: how far each message arrived. */
function StatusSummary({ counts }: { counts: QueueReport }) {
    const { t } = usePreferences();
    const rows = STATUSES.filter(name => MAIN_STATUSES.has(name) || counts.statuses[name]).map(name => {
        const text = describeEvent(name).text ?? describeStatus(groupOf(name)).text;
        return { key: name, text: text ? t(text) : name, value: counts.statuses[name] ?? 0, color: describeStatus(groupOf(name)).color };
    });
    return <Comparison label={t('queue.summary')} rows={rows} />;
}

interface OverviewProps {
    content: ReturnType<typeof useServerData<QueueReport>>;
    group: StatusGroup | undefined;
    onChange: (group: StatusGroup | undefined) => void;
}

/** The whole queue at a glance, before the list. */
export function Overview({ content, group, onChange }: OverviewProps) {
    const { t } = usePreferences();
    return (
        <div className={styles.overview}>
            <div className={styles.side}>
                <StatusTiles counts={content.data} value={group} onChange={onChange} />
                <AdapterSummary />
            </div>
            <Card Icon={ChartNoAxesColumn} title={t('queue.summary')} subtitle={t('queue.summary_subtitle')}>
                <Loaded content={content}>{counts => <StatusSummary counts={counts} />}</Loaded>
            </Card>
        </div>
    );
}
