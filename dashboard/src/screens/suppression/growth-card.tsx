import { ChartNoAxesColumn, Minus, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { fillDays } from '../../messages/days.ts';
import { usePreferences } from '../../preferences.tsx';
import { Bars } from '../../ui/bars.tsx';
import { Card } from '../../ui/card.tsx';
import { Facts } from '../../ui/facts.tsx';
import { HiddenTable } from '../../ui/hidden-table.tsx';
import { IconDisc } from '../../ui/icon-disc.tsx';
import { Explanation } from '../../ui/popover.tsx';
import { measureGrowth, type Trend } from './growth.ts';
import styles from './suppression.module.css';

const DAYS = 30;
const DAYS_BETWEEN_LABELS = 7;
const TRENDS: Record<Trend, { Icon: typeof TrendingUp; color: string }> = {
    none: { Icon: ShieldCheck, color: 'var(--good)' },
    up: { Icon: TrendingUp, color: 'var(--warning)' },
    steady: { Icon: Minus, color: 'var(--info)' },
    down: { Icon: TrendingDown, color: 'var(--good)' }
};

export interface SuppressionStats {
    totalCount: number;
    /** Only the days with new recipients. */
    days: { date: string; count: number }[];
}

/** Says if more recipients enter the list than before: that is how a problem with spam or bounces starts. */
export function GrowthCard({ stats: { totalCount, days } }: { stats: SuppressionStats }) {
    const { t, number, time } = usePreferences();
    const filled = fillDays(days, DAYS, new Date(), { count: 0 });
    const { today, lastWeek, weekBefore, lastMonth, trend } = measureGrowth(filled.map(({ count }) => count));
    const { Icon, color } = TRENDS[trend];
    const formatDay = (date: string, options: Intl.DateTimeFormatOptions) => time(date, { ...options, timeZone: 'UTC' });
    return (
        <Card Icon={ChartNoAxesColumn} title={t('suppression.growth')} subtitle={t('suppression.growth_subtitle')}>
            <div className={styles.total}><b>{number(totalCount)}</b><span>{t('suppression.count')}</span></div>
            <Facts isWide facts={[[t('month.today'), number(today)], [t('suppression.week'), number(lastWeek)], [t('suppression.month'), number(lastMonth)]]} />
            <div className={styles.trend} role="status">
                <IconDisc Icon={Icon} color={color} />
                <p><strong>{t(`suppression.trend_${trend}`)}</strong>{trend !== 'none' && t('suppression.trend_text', { now: number(lastWeek), before: number(weekBefore) })}</p>
            </div>
            {lastMonth > 0 && <Bars bars={filled.map(({ date, count }, index) => ({
                key: date,
                label: (DAYS - 1 - index) % DAYS_BETWEEN_LABELS === 2 ? formatDay(date, { day: 'numeric', month: 'short' }) : undefined,
                parts: [{ value: count, color: index === DAYS - 1 ? 'var(--brand)' : 'var(--neutral)' }],
                details: <Explanation title={formatDay(date, { weekday: 'long', day: 'numeric', month: 'long' })} facts={[[t('suppression.added'), number(count, { isExact: true })]]} />
            }))} />}
            <HiddenTable head={[t('home.date'), t('suppression.added')]} rows={filled.map(({ date, count }) => [formatDay(date, { day: 'numeric', month: 'long' }), count])} />
        </Card>
    );
}
