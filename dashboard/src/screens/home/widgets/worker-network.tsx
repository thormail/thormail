import type { QueueReport } from '@thormail/shared/reports';
import { Cpu, Database, type LucideIcon, Monitor, Server } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { formatMinutes } from '../../../format.ts';
import { usePreferences } from '../../../preferences.tsx';
import { useIsLive, useServerData } from '../../../services.ts';
import { Badge } from '../../../ui/badge.tsx';
import { Facts } from '../../../ui/facts.tsx';
import { Legend } from '../../../ui/legend.tsx';
import { Explanation, Popover } from '../../../ui/popover.tsx';
import { STATE_COLORS } from '../../../workers/state-colors.ts';
import { latestReport, messagesPerMinute, nameOfWorker, sumOf, stateOf, type WorkerNode, type WorkerState } from '../../../workers/worker.ts';
import { BACKEND, chooseDrawn, DASHBOARD, DATABASE, MAX_DRAWN, placeWorkers, type Point, speedOf } from '../network.ts';
import { ofNow } from '../reports.ts';
import { QUEUE_SOURCE } from '../sources.ts';
import styles from './worker-network.module.css';

interface WorkersProps {
    data: WorkerNode[];
}


const at = ({ x, y }: Point) => `translate(${x} ${y})`;

interface NodeProps {
    place: Point;
    size: number;
    kind: 'database' | 'backend' | 'dashboard' | 'worker';
    state?: string;
    Icon: LucideIcon;
    label: string;
    details: ReactNode;
}

/** One part of the system. Its popover says what it does and how it is. */
function Node({ place, size, kind, state, Icon, label, details }: NodeProps) {
    return (
        <Popover content={details}>
            {anchor => (
                <g {...anchor} transform={at(place)} className={styles.node} data-kind={kind} data-state={state} role="button" tabIndex={0} aria-label={label}>
                    <circle className={styles.target} r={Math.max(size + 5, 22)} />
                    <circle className={styles.pulse} r={size} />
                    <circle className={styles.disc} r={size} />
                    <Icon x={-size / 2} y={-size / 2} width={size} height={size} aria-hidden />
                </g>
            )}
        </Popover>
    );
}

/** A message that travels from one part to another. With `beyond`, it goes on to its destination and disappears. */
function Message({ from, to, beyond = 1, delay = 0 }: { from: Point; to: Point; beyond?: number; delay?: number }) {
    const [x, y] = [to.x - from.x, to.y - from.y];
    const path = { '--x': `${x}px`, '--y': `${y}px`, '--far-x': `${x * beyond}px`, '--far-y': `${y * beyond}px`, animationDelay: `${delay}s` };
    return (
        <g transform={at(from)}>
            <g className={styles.message} style={path as CSSProperties}><rect x={-6} y={-4} width={12} height={8} rx={1.5} /><path d="M-5.5,-3.5 0,0.5 5.5,-3.5" /></g>
        </g>
    );
}

function WorkerDetails({ worker, state }: { worker: WorkerNode; state: WorkerState }) {
    const { t, number, percent } = usePreferences();
    const { current_load: load, metadata: { metrics, ram, cpu, session_stats: session, uptime } } = worker;
    return (
        <Explanation title={nameOfWorker(worker)} facts={[
            [t('network.rpm'), number(metrics?.rpm ?? 0)],
            [t('network.load'), number(load)],
            [t('home.success_rate'), percent(metrics?.success_rate ?? 100)],
            [t('network.sent'), number(session?.success ?? 0)],
            [t('home.failed'), number(session?.failed ?? 0)],
            [t('network.uptime'), formatMinutes((uptime ?? 0) / 60)],
            [t('network.resources'), t('network.resources_value', { memory: number(Math.round((ram?.used ?? 0) / 1024 / 1024)), cpu: percent(cpu?.percentage ?? 0) })]
        ]}>{t(`network.${state}_help`)}</Explanation>
    );
}

export function WorkerCount({ data }: WorkersProps) {
    const { t, number } = usePreferences();
    return <Badge tone={data.length > 0 ? 'good' : 'bad'}>{number(data.length)} {t('home.active')}</Badge>;
}

/**
 * The system while it works. Everything that moves is real: a message only travels to a worker that sends,
 * and it goes faster when the worker sends more.
 */
export function WorkerNetwork({ data: workers }: WorkersProps) {
    const { t, number } = usePreferences();
    const isLive = useIsLive();
    const { data: queue } = useServerData<QueueReport>(...QUEUE_SOURCE);
    const waiting = queue ? ofNow(queue).pending : 0;

    const latest = latestReport(workers);
    const drawn = chooseDrawn(workers, latest);
    const points = placeWorkers(drawn.length);
    const nodes = drawn.flatMap((worker, index) => {
        const place = points[index];
        return place ? [{ worker, place, state: stateOf(worker, latest) }] : [];
    });
    const size = drawn.length > 12 ? 11 : 17;
    const height = Math.max(DATABASE.y + 80, ...points.map(({ y }) => y + size + 12));
    const speed = messagesPerMinute(workers);
    const count = (state: WorkerState) => workers.filter(worker => stateOf(worker, latest) === state).length;
    const problems = (['failing', 'late'] as const).filter(state => count(state) > 0).map(state => ({ text: t(`network.${state}`), value: number(count(state)), color: STATE_COLORS[state] }));

    return (
        <>
            <svg className={styles.network} viewBox={`0 0 400 ${height}`} data-live={isLive} role="group" aria-label={t('network.title')}>
                <line className={styles.main} x1={DASHBOARD.x} y1={DASHBOARD.y} x2={BACKEND.x} y2={BACKEND.y} />
                <line className={styles.main} x1={BACKEND.x} y1={BACKEND.y} x2={DATABASE.x} y2={DATABASE.y} />
                {speed > 0 && <g className={styles.incoming} data-speed={speedOf(speed)}><Message from={BACKEND} to={DATABASE} /></g>}
                {nodes.map(({ worker, place, state }, index) => (
                    <g key={worker.id} className={styles.route} data-state={state} data-speed={speedOf(worker.metadata.metrics?.rpm ?? 0)}>
                        <line x1={DATABASE.x} y1={DATABASE.y} x2={place.x} y2={place.y} />
                        {(state === 'sending' || state === 'failing') && <Message from={DATABASE} to={place} beyond={1.3} delay={-index * 0.37} />}
                    </g>
                ))}

                <circle className={styles.halo} cx={DATABASE.x} cy={DATABASE.y} r={44} data-waiting={waiting > 0} />
                <Node place={DATABASE} size={28} kind="database" Icon={Database} label={t('network.queue')}
                    details={<Explanation title={t('network.queue')} facts={[[t('home.pending'), number(waiting)], [t('home.processing'), number(queue?.processing ?? 0)]]}>{t('network.queue_help')}</Explanation>} />
                <Node place={BACKEND} size={20} kind="backend" Icon={Server} label={t('network.backend')} details={<Explanation title={t('network.backend')}>{t('network.backend_help')}</Explanation>} />
                <Node place={DASHBOARD} size={16} kind="dashboard" Icon={Monitor} label={t('network.dashboard')} details={<Explanation title={t('network.dashboard')}>{t('network.dashboard_help')}</Explanation>} />
                {waiting > 0 && <text x={DATABASE.x} y={DATABASE.y + 60} aria-hidden>{t('network.waiting', { count: number(waiting) })}</text>}
                {nodes.map(({ worker, place, state }) => (
                    <Node key={worker.id} place={place} size={size} kind="worker" state={state} Icon={Cpu}
                        label={`${nameOfWorker(worker)}, ${t(`network.${state}`)}`} details={<WorkerDetails worker={worker} state={state} />} />
                ))}
            </svg>

            {!isLive && <p className={styles.note} role="status">{t('network.offline')}</p>}
            {workers.length === 0 && <p className={styles.note}>{t('home.workers_empty')}</p>}
            {workers.length > MAX_DRAWN && <p className={styles.note}>{t('network.more', { count: number(workers.length - MAX_DRAWN) })}</p>}
            {problems.length > 0 && <Legend items={problems} />}
            <Facts isWide facts={[
                [t('network.rpm'), number(speed)],
                [t('network.load'), number(sumOf(workers, worker => worker.current_load))],
                [t('network.sent'), number(sumOf(workers, ({ metadata }) => metadata.session_stats?.success))]
            ]} />
        </>
    );
}
