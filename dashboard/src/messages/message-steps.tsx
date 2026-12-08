import { ChevronDown } from 'lucide-react';
import { useAdapterName } from '../adapters/use-adapters.ts';
import { formatElapsed, SHORT_DATE, toText } from '../format.ts';
import { usePreferences } from '../preferences.tsx';
import { type Fact, Facts } from '../ui/facts.tsx';
import { IconDisc } from '../ui/icon-disc.tsx';
import type { MessageEvent } from './message.ts';
import styles from './message-steps.module.css';
import { iconOfEvent } from './event-icons.ts';
import { describeDetail, describeEvent } from './status.ts';

/** The step and its colour already say it. */
const REPEATED_DETAILS = new Set(['is_success', 'is_temporary']);

/** Less than this is the same moment for a person. */
const MIN_SHOWN_MS = 100;
/** After these steps the message waits for the next one. */
const WAITS = new Set(['queued', 'rescheduled', 'no_active_adapters', 'provider_not_found', 'provider_paused']);

/** Everything that happened to a message, with its date. */
export function MessageSteps({ events }: { events: MessageEvent[] }) {
    const adapterName = useAdapterName();
    const { t, time } = usePreferences();
    if (events.length === 0) return <p>{t('history.no_steps')}</p>;
    return (
        <ol className={styles.steps}>
            {events.map(({ id, status, provider_identifier: adapter, error, created_at: date, duration_ms: duration, metadata }, index) => {
                const { text, color } = describeEvent(status);
                const facts = Object.entries(metadata ?? {}).filter(([name, value]) => value !== null && !REPEATED_DETAILS.has(name)).map(([name, value]): Fact => {
                    const label = describeDetail(name);
                    return [label ? t(label) : name.replaceAll('_', ' '), name === 'lag_ms' ? formatElapsed(Number(value)) : toText(value)];
                });
                const next = events[index + 1];
                const wait = next && WAITS.has(status) ? Date.parse(next.created_at) - Date.parse(date) : 0;
                const notes = [
                    adapter !== null && adapter !== events[index - 1]?.provider_identifier && adapterName(adapter),
                    wait >= MIN_SHOWN_MS && t('message.waited', { time: formatElapsed(wait) }),
                    duration !== null && duration >= MIN_SHOWN_MS && formatElapsed(duration)
                ].filter(Boolean);
                const step = (
                    <>
                        <span className={styles.name}><strong>{text ? t(text) : status}</strong>{notes.length > 0 && <small>{notes.join(' · ')}</small>}</span>
                        <time dateTime={date}>{time(date, SHORT_DATE)}</time>
                        <ChevronDown size={16} aria-hidden />
                    </>
                );
                return (
                    <li key={id}>
                        <div className={styles.disc}><IconDisc Icon={iconOfEvent(status)} color={color} /></div>
                        {facts.length > 0 ? <details><summary className={styles.row}>{step}</summary><Facts facts={facts} /></details> : <div className={styles.row}>{step}</div>}
                        {error && <code>{error}</code>}
                    </li>
                );
            })}
        </ol>
    );
}
