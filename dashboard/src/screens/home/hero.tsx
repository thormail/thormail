import type { HealthReport, QueueReport, TodayReport } from '@thormail/shared/reports';
import { Check, CircleCheck, Clock, Send, Server, SlidersHorizontal } from 'lucide-react';
import { formatMinutes } from '../../format.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData } from '../../services.ts';
import { messagesPerMinute, type WorkerNode } from '../../workers/worker.ts';
import { HeroPanel, HeroTile, HeroTiles, LiveMark } from '../../ui/hero.tsx';
import styles from './hero.module.css';
import { minutesLeft, ofNow, rateHealth, systemState } from './reports.ts';
import { HEALTH_SOURCE, QUEUE_SOURCE, TODAY_SOURCE, WORKERS_SOURCE } from './sources.ts';

function Progress({ queue, speed }: { queue: QueueReport; speed: number }) {
    const { t, number } = usePreferences();
    const { pending, processing, total } = queue;
    if (total === 0) return null;
    const finished = total - pending - processing;
    const minutes = minutesLeft(queue, speed);
    const parts = [['home.completed', finished, 'completed'], ['home.processing', processing, 'processing'], ['home.pending', pending, 'pending']] as const;
    return (
        <div className={styles.progress}>
            <div className={styles.row}>
                <h2>{t('home.progress')}</h2>
                <p><b>{number(finished)}</b> / {number(total)} ({Math.floor(finished / total * 100)}%)</p>
            </div>
            <div className={styles.bar} aria-hidden>
                {parts.map(([key, count, part]) => count > 0 && <span key={key} data-part={part} style={{ flexGrow: count }} />)}
            </div>
            <div className={styles.row}>
                <ul>{parts.map(([key, count, part]) => <li key={key} data-part={part}>{t(key)}: {number(count)}</li>)}</ul>
                {pending + processing > 0 && (
                    <p className={styles.time}><Clock size={14} aria-hidden />{t('home.time_left', { time: minutes === undefined ? t('home.no_speed') : formatMinutes(minutes) })}</p>
                )}
            </div>
        </div>
    );
}

/** Answers if everything is fine, in words first and then in numbers. */
export function Hero({ isEditing, onEdit }: { isEditing: boolean; onEdit: () => void }) {
    const { t, number, percent } = usePreferences();
    const today = useServerData<{ stats: TodayReport }>(...TODAY_SOURCE).data?.stats;
    const health = useServerData<{ stats: HealthReport }>(...HEALTH_SOURCE).data?.stats;
    const { data } = useServerData<QueueReport>(...QUEUE_SOURCE);
    const queue = data && ofNow(data);
    const { data: workers } = useServerData<WorkerNode[]>(...WORKERS_SOURCE);
    const state = health && queue && workers && systemState({ workers: workers.length, waiting: queue.pending + queue.processing, health: rateHealth(health).level });
    return (
        <HeroPanel title={state ? t(`system.${state}`) : t('home.title')} text={state ? t(`system.${state}_text`) : t('home.text')} aside={
                <div className={styles.tools}>
                    <LiveMark />
                    <button type="button" onClick={onEdit}>{isEditing ? <Check size={16} aria-hidden /> : <SlidersHorizontal size={16} aria-hidden />}{t(isEditing ? 'layout.done' : 'layout.edit')}</button>
                </div>
            }>
            <HeroTiles>
                <HeroTile Icon={Send} tone="plain" label={t('home.sent_today')} value={today && number(today.total_success)} />
                <HeroTile Icon={CircleCheck} tone="good" label={t('home.success_rate')} value={today && today.total_sent > 0 ? percent(today.success_rate) : undefined} />
                <HeroTile Icon={Server} tone="info" label={t('home.active_workers')} value={workers && number(workers.length)} />
                <HeroTile Icon={Clock} tone="warning" label={t('home.in_queue')} value={queue && number(queue.pending)} />
            </HeroTiles>
            {queue && <Progress queue={queue} speed={messagesPerMinute(workers ?? [])} />}
        </HeroPanel>
    );
}
