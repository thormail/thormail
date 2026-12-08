import type { ReactNode } from 'react';
import styles from './bars.module.css';
import { Popover } from './popover.tsx';

interface Bar {
    key: string;
    /** Only some bars need a text under them. */
    label?: string | undefined;
    parts: { value: number; color: string }[];
    details: ReactNode;
}

/** A value for each moment. It needs a hidden table with the same numbers. */
export function Bars({ bars }: { bars: Bar[] }) {
    const max = Math.max(1, ...bars.map(({ parts }) => parts.reduce((sum, { value }) => sum + value, 0)));
    return (
        <div className={styles.bars} aria-hidden>
            {bars.map(({ key, label, parts, details }) => (
                <div key={key}>
                    <Popover content={details}>
                        {({ ref, onPointerEnter, onPointerLeave, onClick }) => (
                            <div ref={ref} className={styles.bar} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave} onClick={onClick}>
                                {parts.map(({ value, color }) => value > 0 && <span key={color} style={{ height: `${value / max * 100}%`, background: color }} />)}
                            </div>
                        )}
                    </Popover>
                    <small>{label}</small>
                </div>
            ))}
        </div>
    );
}
