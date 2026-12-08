import type { HealthReport } from '@thormail/shared/reports';
import { Clock, TriangleAlert, Undo2 } from 'lucide-react';
import { usePreferences } from '../../../preferences.tsx';
import { Badge, type Tone } from '../../../ui/badge.tsx';
import { type HealthLevel, rateHealth } from '../reports.ts';
import styles from './service-health.module.css';

const TONES: Record<HealthLevel, Tone> = { ok: 'good', warning: 'warning', critical: 'bad' };
const LEVELS: HealthLevel[] = ['ok', 'warning', 'critical'];
const ICONS = { failures: TriangleAlert, bounces: Undo2, pending: Clock };

interface ServiceHealthProps {
    data: { stats: HealthReport };
}

export function HealthBadge({ data: { stats } }: ServiceHealthProps) {
    const { level } = rateHealth(stats);
    return <Badge tone={TONES[level]}>{usePreferences().t(`health.${level}`)}</Badge>;
}

export function ServiceHealth({ data: { stats } }: ServiceHealthProps) {
    const { t, number, percent } = usePreferences();
    const { level, parts: { failures, bounces, pending } } = rateHealth(stats);
    const parts = [
        { name: 'failures', value: percent(failures.value), usual: percent(failures.average), level: failures.level },
        { name: 'bounces', value: percent(bounces.value), usual: percent(bounces.average), level: bounces.level },
        { name: 'pending', value: number(pending.value), usual: undefined, level: pending.level }
    ] as const;
    return (
        <>
            <p>{t(`health.${level}_text`)}</p>
            <div className={styles.scale} aria-hidden>
                {LEVELS.map(item => <span key={item} data-tone={TONES[item]} data-current={item === level}>{t(`health.${item}`)}</span>)}
            </div>
            <div className={styles.parts}>
                {parts.map(({ name, value, usual, level: partLevel }) => {
                    const Icon = ICONS[name];
                    return (
                        <div key={name} data-tone={TONES[partLevel]}>
                            <span><Icon size={16} aria-hidden />{t(`health.${name}`)}</span><b>{value}</b>
                            {usual !== undefined && <small>{t('health.usual', { value: usual })}</small>}
                        </div>
                    );
                })}
            </div>
        </>
    );
}
