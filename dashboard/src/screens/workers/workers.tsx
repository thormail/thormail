import { CircleCheck, CircleX, Cpu, Gauge, type LucideIcon, Moon, Send, TriangleAlert, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { findByText } from '../../format.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData } from '../../services.ts';
import { Card } from '../../ui/card.tsx';
import { Code } from '../../ui/code.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Pagination } from '../../ui/pagination.tsx';
import { SearchField } from '../../ui/search-field.tsx';
import { StatTile } from '../../ui/stat-tile.tsx';
import { HeroMeter, HeroPanel, HeroTile, HeroTiles, LiveMark } from '../../ui/hero.tsx';
import { StatusPanel } from '../../ui/status-panel.tsx';
import { findProblems, GOOD_SUCCESS_RATE, successRate, sumOf, latestReport, messagesPerMinute, nameOfWorker, stateOf, WORKER_STATES, type WorkerNode, type WorkerState } from '../../workers/worker.ts';
import { STATE_COLORS } from '../../workers/state-colors.ts';
import { WorkerCard } from './worker-card.tsx';
import styles from './workers.module.css';

const PAGE_SIZE = 24;
/** With fewer, all of them are on the screen. */
const MIN_TO_SEARCH = 7;
const STATE_ICONS: Record<WorkerState, LucideIcon> = { sending: Send, idle: Moon, failing: TriangleAlert, late: WifiOff };

function Summary({ workers, inTrouble }: { workers: WorkerNode[]; inTrouble: number }) {
    const { t, number, percent } = usePreferences();
    const sent = sumOf(workers, ({ metadata }) => metadata.session_stats?.success);
    const failed = sumOf(workers, ({ metadata }) => metadata.session_stats?.failed);
    const load = sumOf(workers, worker => worker.current_load);
    const room = sumOf(workers, ({ metadata }) => metadata.concurrency);
    return (
        <HeroPanel isAlert={inTrouble > 0} title={t(inTrouble > 0 ? 'workers.problems' : 'workers.good')} aside={<LiveMark />}
            text={t(inTrouble > 0 ? 'workers.problems_text' : 'workers.good_text', { count: number(inTrouble), total: number(workers.length) })}>
            <HeroTiles>
                <HeroTile Icon={Cpu} tone="info" label={t('workers.total')} value={number(workers.length)} />
                <HeroTile Icon={Gauge} tone="plain" label={t('network.rpm')} value={number(messagesPerMinute(workers))} />
                <HeroTile Icon={Send} tone="good" label={t('workers.sent')} value={number(sent)} />
                <HeroTile Icon={CircleCheck} tone={sent + failed > 0 && successRate(sent, failed) < GOOD_SUCCESS_RATE ? 'warning' : 'good'} label={t('home.success_rate')} value={sent + failed > 0 ? percent(successRate(sent, failed)) : undefined} />
            </HeroTiles>
            {room > 0 && (
                <HeroMeter label={t('workers.capacity')} value={t('workers.of', { value: number(load), total: number(room) })} part={load / room}
                    text={t(load >= room ? 'workers.capacity_full' : 'workers.capacity_text', { total: number(room) })} />
            )}
        </HeroPanel>
    );
}

function NoWorkers() {
    const { t } = usePreferences();
    return (
        <Card Icon={Cpu} title={t('workers.summary')} subtitle={t('workers.subtitle')}>
            <StatusPanel Icon={CircleX} color="var(--bad)" title={t('system.no_workers')} text={t('workers.none_text')} />
            <p>{t('workers.start')}</p>
            <Code text="docker compose up -d worker" />
        </Card>
    );
}

function WorkerList({ workers }: { workers: WorkerNode[] }) {
    const { t, number } = usePreferences();
    const [state, setState] = useState<WorkerState>();
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const latest = latestReport(workers);
    const all = workers.map(worker => ({ worker, state: stateOf(worker, latest), problems: findProblems(worker, latest) }))
        .sort((a, b) => Number(b.problems.length > 0) - Number(a.problems.length > 0) || nameOfWorker(a.worker).localeCompare(nameOfWorker(b.worker), undefined, { numeric: true }) || (a.worker.id < b.worker.id ? -1 : 1));
    const found = findByText(all.filter(item => !state || item.state === state), search, ({ worker }) => `${nameOfWorker(worker)} ${worker.hostname} ${worker.metadata.ip ?? ''} ${worker.pid}`);
    const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
    // The workers come and go, so the page can be gone too.
    const current = Math.min(page, pages);
    return (
        <>
            <Summary workers={workers} inTrouble={all.filter(({ problems }) => problems.length > 0).length} />
            <div className={styles.tiles} role="group" aria-label={t('workers.state')}>
                {WORKER_STATES.map(name => (
                    <StatTile key={name} Icon={STATE_ICONS[name]} label={t(`network.${name}`)} value={number(all.filter(item => item.state === name).length)} color={STATE_COLORS[name]} isEmpty={!all.some(item => item.state === name)}
                        isChosen={state === name} onClick={() => { setState(state === name ? undefined : name); setPage(1); }} />
                ))}
            </div>
            {workers.length >= MIN_TO_SEARCH && <SearchField label={t('workers.search')} value={search} onChange={text => { setSearch(text); setPage(1); }} />}
            {found.length === 0 && <p className={styles.empty}>{t('workers.not_found')}</p>}
            <ul className={styles.list}>
                {found.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(({ worker, ...item }) => <li key={worker.id}><WorkerCard worker={worker} {...item} /></li>)}
            </ul>
            <Pagination page={current} pages={pages} onChange={setPage} />
        </>
    );
}

/** Who sends the messages, and if somebody has to do something. The workers are the same for all the workspaces. */
export function Workers() {
    const content = useServerData<WorkerNode[]>('/api/queue/workers', { topics: ['workers'] });
    return <div className={styles.workers}><Loaded content={content}>{workers => workers.length === 0 ? <NoWorkers /> : <WorkerList workers={workers} />}</Loaded></div>;
}
