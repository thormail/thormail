import type { DayReport } from '@thormail/shared/reports';
import { type PointerEvent, useState } from 'react';
import { usePreferences } from '../preferences.tsx';
import { HiddenTable } from '../ui/hidden-table.tsx';
import { Legend } from '../ui/legend.tsx';
import { fillDays, roundUp } from './days.ts';
import { Dot } from '../ui/dot.tsx';
import styles from './delivery-chart.module.css';

const SERIES = [
    { name: 'total_success', text: 'home.success', color: 'var(--good)' },
    { name: 'total_failed', text: 'home.failed', color: 'var(--bad)' },
    { name: 'total_bounced', text: 'home.bounced', color: 'var(--warning)' }
] as const;
/** A week has a name for each day. In more days, only some dates fit. */
const WEEK = 7;
const MAX_DATES = 5;
const WIDTH = 600;
const HEIGHT = 170;
const TOP = 10;

/** A soft line that never goes over or under its points. */
const toPath = (points: { x: number; y: number }[]) => points.map(({ x, y }, index) => {
    const previous = points[index - 1];
    if (!previous) return `M${x},${y}`;
    const middle = (previous.x + x) / 2;
    return `C${middle},${previous.y} ${middle},${y} ${x},${y}`;
}).join('');

/** What happened to the messages of each day, until today. */
export function DeliveryChart({ stats, count }: { stats: DayReport[]; count: number }) {
    const { t, language, number } = usePreferences();
    const [selected, setSelected] = useState<number>();
    const days = fillDays(stats, count, new Date(), { total_success: 0, total_failed: 0, total_bounced: 0 });
    const highest = Math.max(...days.flatMap(day => SERIES.map(({ name }) => day[name])));
    const max = roundUp(highest);
    if (highest === 0) return <p>{t('home.trend_empty')}</p>;

    const toX = (index: number) => index / (count - 1) * WIDTH;
    const toY = (value: number) => HEIGHT - value / max * (HEIGHT - TOP);
    const formatDay = (date: string, weekday: 'short' | 'long') => new Date(date).toLocaleDateString(language, { weekday, timeZone: 'UTC', ...weekday === 'long' && { day: 'numeric', month: 'short' } });
    const select = ({ currentTarget, clientX }: PointerEvent) => {
        const { left, width } = currentTarget.getBoundingClientRect();
        setSelected(Math.min(count - 1, Math.max(0, Math.round((clientX - left) / width * (count - 1)))));
    };
    const labels = count > WEEK ? Array.from({ length: MAX_DATES }, (_, index) => days[Math.round(index / (MAX_DATES - 1) * (count - 1))]!) : days;
    const day = selected === undefined ? undefined : days[selected];
    return (
        <>
            <div className={styles.chart} onPointerMove={select} onPointerDown={select} onPointerLeave={() => setSelected(undefined)}>
                <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden>
                    {[0, 0.5, 1].map(part => <line key={part} className={styles.grid} x1={0} x2={WIDTH} y1={toY(max * part)} y2={toY(max * part)} />)}
                    {SERIES.toReversed().map(({ name, color }) => {
                        const line = toPath(days.map((item, index) => ({ x: toX(index), y: toY(item[name]) })));
                        return (
                            <g key={name}>
                                {name === 'total_success' && <path d={`${line}V${HEIGHT}H0Z`} fill={color} opacity={0.12} />}
                                <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                            </g>
                        );
                    })}
                    {selected !== undefined && <line className={styles.cursor} x1={toX(selected)} x2={toX(selected)} y1={0} y2={HEIGHT} />}
                </svg>
                <span className={styles.max} aria-hidden>{number(max)}</span>
                <span className={styles.zero} aria-hidden>0</span>
                {day && selected !== undefined && (
                    <div className={styles.tooltip} style={selected < count / 2 ? { left: `calc(${selected / (count - 1) * 100}% + 0.75rem)` } : { right: `calc(${100 - selected / (count - 1) * 100}% + 0.75rem)` }}>
                        <strong>{formatDay(day.date, 'long')}</strong>
                        {SERIES.map(({ name, text, color }) => <span key={name}><Dot color={color} />{t(text)} <b>{number(day[name], { isExact: true })}</b></span>)}
                    </div>
                )}
            </div>
            <div className={styles.days} aria-hidden>{labels.map(({ date }) => <span key={date}>{count > WEEK ? new Date(date).toLocaleDateString(language, { day: 'numeric', month: 'short', timeZone: 'UTC' }) : formatDay(date, 'short')}</span>)}</div>
            <Legend items={SERIES.map(({ name, text, color }) => ({ text: t(text), color, value: number(days.reduce((sum, item) => sum + item[name], 0)) }))} />
            <HiddenTable head={[t('home.date'), ...SERIES.map(({ text }) => t(text))]} rows={days.map(item => [formatDay(item.date, 'long'), ...SERIES.map(({ name }) => item[name])])} />
        </>
    );
}
