import type { CapacityReport } from '@thormail/shared/reports';
import { fillDays } from '../../../messages/days.ts';
import { usePreferences } from '../../../preferences.tsx';
import { Bars } from '../../../ui/bars.tsx';
import { Facts } from '../../../ui/facts.tsx';
import { HiddenTable } from '../../../ui/hidden-table.tsx';
import { Explanation } from '../../../ui/popover.tsx';

const DAYS = 30;
const DAYS_BETWEEN_LABELS = 7;
/** A day this close to the average is a normal day. */
const NORMAL_DIFFERENCE = 0.2;

function describeToday(today: number, average: number): 'quiet' | 'normal' | 'busy' {
    if (today > average * (1 + NORMAL_DIFFERENCE)) return 'busy';
    return today < average * (1 - NORMAL_DIFFERENCE) ? 'quiet' : 'normal';
}

export function MonthActivity({ data: { stats } }: { data: { stats: CapacityReport } }) {
    const { t, number, time } = usePreferences();
    if (stats.total_30d === 0) return <p>{t('month.empty')}</p>;
    const days = fillDays(stats.history, DAYS, new Date(), { count: 0 });
    const formatDay = (date: string, options: Intl.DateTimeFormatOptions) => time(date, { ...options, timeZone: 'UTC' });
    return (
        <>
            <p>{t(`month.${describeToday(stats.today_volume, stats.avg_daily)}`)}</p>
            <Bars bars={days.map(({ date, count }, index) => ({
                key: date,
                label: (DAYS - 1 - index) % DAYS_BETWEEN_LABELS === 2 ? formatDay(date, { day: 'numeric', month: 'short' }) : undefined,
                parts: [{ value: count, color: index === DAYS - 1 ? 'var(--brand)' : 'var(--neutral)' }],
                details: <Explanation title={formatDay(date, { weekday: 'long', day: 'numeric', month: 'long' })} facts={[[t('home.success'), number(count, { isExact: true })]]} />
            }))} />
            <Facts isWide facts={[
                [t('month.today'), number(stats.today_volume)], [t('month.average'), number(stats.avg_daily)],
                [t('month.busiest'), number(stats.max_capacity)], [t('month.total'), number(stats.total_30d)]
            ]} />
            <HiddenTable head={[t('home.date'), t('home.success')]} rows={days.map(({ date, count }) => [formatDay(date, { day: 'numeric', month: 'long' }), count])} />
        </>
    );
}
