import { type Adapter, nameOf } from '../../adapters/adapter.ts';
import { AdapterLogo } from '../../adapters/adapter-logo.tsx';
import { findChannel } from '../../adapters/channel.ts';
import { type RuleAdapter, shareOut } from '../../adapters/rule.ts';
import { usePreferences } from '../../preferences.tsx';
import styles from './rules.module.css';

const MAX_WEIGHT = 100;

interface RuleAdaptersProps {
    /** The connected ones. */
    adapters: Adapter[];
    value: RuleAdapter[];
    onChange: (value: RuleAdapter[]) => void;
}

/** With which adapters, and how many messages for each one. */
export function RuleAdapters({ adapters, value, onChange }: RuleAdaptersProps) {
    const { t, percent } = usePreferences();
    const shares = shareOut(value);
    // A rule can have an adapter that was disconnected later.
    const lost = value.filter(item => !adapters.some(({ identifier }) => identifier === item.adapter));
    const options = [
        ...adapters.map(adapter => ({ id: adapter.identifier, name: nameOf(adapter), logo: <AdapterLogo name={adapter.name} channel={findChannel([adapter.type ?? 'email'])} />, note: adapter.isActive ? '' : t('adapter_state.paused') })),
        ...lost.map(({ adapter: id }) => ({ id, name: id, logo: <AdapterLogo name={id} channel="api" />, note: t('rule.disconnected') }))
    ];
    return (
        <ul className={styles.options}>
            {options.map(({ id, name, logo, note }) => {
                const index = value.findIndex(({ adapter }) => adapter === id);
                const chosen = value[index];
                return (
                    <li key={id} data-chosen={chosen !== undefined}>
                        <label>
                            {logo}<span><strong>{name}</strong>{note && <small>{note}</small>}</span>
                            <input type="checkbox" checked={chosen !== undefined} onChange={() => onChange(chosen ? value.filter(item => item !== chosen) : [...value, { adapter: id, priority: MAX_WEIGHT / 2 }])} />
                        </label>
                        {chosen && value.length > 1 && (
                            <div className={styles.share}>
                                <input type="range" min={0} max={Math.max(MAX_WEIGHT, chosen.priority)} value={chosen.priority} aria-label={t('rule.share', { name })}
                                    onChange={event => onChange(value.map(item => item === chosen ? { ...item, priority: event.target.valueAsNumber } : item))} />
                                <b>{percent(Math.round(shares[index] ?? 0))}</b>
                            </div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
