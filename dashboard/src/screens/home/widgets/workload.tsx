import type { WorkloadRange, WorkloadReport } from '@thormail/shared/reports';
import { usePreferences } from '../../../preferences.tsx';
import { Meter } from '../../../ui/meter.tsx';

const RANGES: WorkloadRange[] = ['today', 'week', '15d', 'month'];

export function Workload({ data: { stats } }: { data: { stats: WorkloadReport } }) {
    const { t, number } = usePreferences();
    const waiting = stats.month.received - stats.month.processed;
    return (
        <>
            <p>{waiting > 0 ? t('workload.behind', { count: number(waiting) }) : t('workload.up_to_date')}</p>
            <ul>
                {RANGES.map(range => {
                    const { received, processed } = stats[range];
                    return (
                        <Meter key={range} label={t(`workload.${range}`)} value={t('workload.value', { processed: number(processed), received: number(received) })}
                            part={received > 0 ? processed / received : 1} color={processed < received ? 'var(--info)' : 'var(--good)'} />
                    );
                })}
            </ul>
        </>
    );
}
