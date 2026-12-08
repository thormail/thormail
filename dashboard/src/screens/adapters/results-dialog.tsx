import type { DayReport } from '@thormail/shared/reports';
import { useState } from 'react';
import { type Adapter, nameOf } from '../../adapters/adapter.ts';
import { DeliveryChart } from '../../messages/delivery-chart.tsx';
import { usePreferences } from '../../preferences.tsx';
import { useServerData } from '../../services.ts';
import { Dialog } from '../../ui/dialog.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Segments } from '../../ui/segments.tsx';

const RANGES = { '7d': 7, '30d': 30, '90d': 90 } as const;
type Range = keyof typeof RANGES;

/** How one adapter worked in the last days. */
export function ResultsDialog({ adapter, onClose }: { adapter: Adapter; onClose: () => void }) {
    const { t } = usePreferences();
    const [range, setRange] = useState<Range>('30d');
    const content = useServerData<{ stats: DayReport[] }>('/api/stats/trends', { topics: ['queue'], query: { range, adapter: adapter.identifier } });
    return (
        <Dialog title={nameOf(adapter)} text={t('adapter.results_text')} onClose={onClose}
            aside={<Segments label={t('queue.range')} value={range} options={(Object.keys(RANGES) as Range[]).map(value => ({ value, text: t('adapter.days', { count: RANGES[value] }) }))} onChange={setRange} />}>
            {/* The data of another range would be drawn with the wrong days, so it waits for its own. */}
            <Loaded content={content}>{({ stats }) => <DeliveryChart stats={stats} count={RANGES[range]} />}</Loaded>
        </Dialog>
    );
}
