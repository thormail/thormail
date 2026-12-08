import { usePreferences } from '../../../preferences.tsx';
import { Bars } from '../../../ui/bars.tsx';
import { HiddenTable } from '../../../ui/hidden-table.tsx';
import { Legend } from '../../../ui/legend.tsx';
import { Explanation } from '../../../ui/popover.tsx';

interface HourStats {
    hour: string;
    sent: number;
    failed: number;
}

const HOURS_BETWEEN_LABELS = 4;

export function HourlyActivity({ data: { stats } }: { data: { stats: HourStats[] } }) {
    const { t, number, time } = usePreferences();
    const busiest = stats.reduce<HourStats | undefined>((best, item) => item.sent + item.failed > (best ? best.sent + best.failed : 0) ? item : best, undefined);
    if (!busiest) return <p>{t('hours.empty')}</p>;
    const hourOf = ({ hour }: HourStats) => time(hour, { hour: '2-digit', minute: '2-digit' });
    return (
        <>
            <p>{t('hours.text', { hour: hourOf(busiest), count: number(busiest.sent + busiest.failed) })}</p>
            <Bars bars={stats.map((item, index) => ({
                key: item.hour,
                label: index % HOURS_BETWEEN_LABELS === 1 ? hourOf(item) : undefined,
                parts: [{ value: item.sent, color: 'var(--good)' }, { value: item.failed, color: 'var(--bad)' }],
                details: <Explanation title={time(item.hour, { weekday: 'long', hour: '2-digit', minute: '2-digit' })}
                    facts={[[t('home.success'), number(item.sent, { isExact: true })], [t('home.failed'), number(item.failed, { isExact: true })]]} />
            }))} />
            <Legend items={[
                { text: t('home.success'), value: number(stats.reduce((sum, { sent }) => sum + sent, 0)), color: 'var(--good)' },
                { text: t('home.failed'), value: number(stats.reduce((sum, { failed }) => sum + failed, 0)), color: 'var(--bad)' }
            ]} />
            <HiddenTable head={[t('home.date'), t('home.success'), t('home.failed')]} rows={stats.map(item => [time(item.hour, { weekday: 'long', hour: '2-digit', minute: '2-digit' }), item.sent, item.failed])} />
        </>
    );
}
