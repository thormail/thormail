import { Server, TriangleAlert } from 'lucide-react';
import { formatMinutes } from '../../format.ts';
import { usePreferences } from '../../preferences.tsx';
import { Card } from '../../ui/card.tsx';
import { Facts } from '../../ui/facts.tsx';
import { IconDisc } from '../../ui/icon-disc.tsx';
import { Meter } from '../../ui/meter.tsx';
import { nameOfWorker, type WorkerNode, type WorkerProblem, type WorkerState } from '../../workers/worker.ts';
import { STATE_COLORS } from '../../workers/state-colors.ts';
import styles from './worker-card.module.css';

const MEGABYTE = 1024 ** 2;

/** A bar that is almost full has another colour. */
function colorOf(part: number): string {
    if (part >= 0.9) return 'var(--bad)';
    return part >= 0.7 ? 'var(--warning)' : 'var(--good)';
}

interface WorkerCardProps {
    worker: WorkerNode;
    state: WorkerState;
    problems: WorkerProblem[];
}

/** One worker: how it is, what it needs, and its numbers. */
export function WorkerCard({ worker, state, problems }: WorkerCardProps) {
    const { t, number, percent, time } = usePreferences();
    const { hostname, pid, current_load: load, last_heartbeat: lastReport, metadata: { ip, concurrency, metrics, cpu, ram, session_stats: session, uptime } } = worker;
    const name = nameOfWorker(worker);
    const size = (bytes: number) => bytes >= 1024 * MEGABYTE ? `${number(Math.round(bytes / MEGABYTE / 102.4) / 10)} GB` : `${number(Math.round(bytes / MEGABYTE))} MB`;
    const cpuPart = (cpu?.percentage ?? 0) / 100;
    const memoryPart = ram?.total ? ram.used / ram.total : 0;
    return (
        <Card lead={<IconDisc Icon={Server} color={STATE_COLORS[state]} isActive={state === 'sending'} />} title={name} subtitle={t(`network.${state}`)}>
            {problems.length > 0 && (
                <ul className={styles.problems}>
                    {problems.map(problem => <li key={problem}><TriangleAlert size={16} aria-hidden /><p><strong>{t(`worker_problem.${problem}`)}</strong>{t(`worker_problem.${problem}_text`)}</p></li>)}
                </ul>
            )}
            <div className={styles.main}>
                <p><b>{number(metrics?.rpm ?? 0)}</b>{t('workers.per_minute')}</p>
                <p><b>{metrics && metrics.rpm > 0 ? percent(metrics.success_rate) : '–'}</b>{t('workers.success')}</p>
            </div>
            <ul>
                {/* To send as much as it can is good, so this bar has no alarm. */}
                {concurrency !== undefined && <Meter label={t('network.load')} value={t('workers.of', { value: number(load), total: number(concurrency) })} part={load / concurrency} color="var(--brand-strong)" />}
                <Meter label={t('workers.cpu')} value={percent(cpu?.percentage ?? 0)} part={cpuPart} color={colorOf(cpuPart)} />
                <Meter label={t('workers.memory')} value={ram?.total ? t('workers.of', { value: size(ram.used), total: size(ram.total) }) : size(ram?.used ?? 0)} part={memoryPart} color={colorOf(memoryPart)} />
            </ul>
            <Facts facts={[
                [t('network.sent'), number(session?.success ?? 0)],
                [t('home.failed'), number(session?.failed ?? 0)],
                [t('network.uptime'), formatMinutes((uptime ?? 0) / 60)],
                [t('workers.last_report'), time(lastReport, { timeStyle: 'medium' })]
            ]} />
            <p className={styles.place}>{[ip, name === hostname ? undefined : hostname, `PID ${pid}`].filter(Boolean).join(' · ')}</p>
        </Card>
    );
}
