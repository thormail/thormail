import type { AdapterReport } from '@thormail/shared/reports';
import { useAdapterName } from '../../../adapters/use-adapters.ts';
import { usePreferences } from '../../../preferences.tsx';
import { Meter } from '../../../ui/meter.tsx';

const MAX_ADAPTERS = 5;
const GOOD_RATE = 98;
const FAIR_RATE = 90;

function colorOf(rate: number): string {
    if (rate >= GOOD_RATE) return 'var(--good)';
    return rate >= FAIR_RATE ? 'var(--warning)' : 'var(--bad)';
}

export function AdapterResults({ data: { stats } }: { data: { stats: AdapterReport[] } }) {
    const { t, percent } = usePreferences();
    const adapterName = useAdapterName();
    if (stats.length === 0) return <p>{t('adapters.empty')}</p>;
    return (
        <ul>
            {stats.slice(0, MAX_ADAPTERS).map(({ provider_identifier: identifier, success_rate: rate }) => (
                <Meter key={identifier} label={adapterName(identifier)} value={percent(rate)} part={rate / 100} color={colorOf(rate)} />
            ))}
        </ul>
    );
}
