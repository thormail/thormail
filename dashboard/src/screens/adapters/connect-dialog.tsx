import { ChevronRight, PackageSearch } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Adapter } from '../../adapters/adapter.ts';
import { AdapterLogo } from '../../adapters/adapter-logo.tsx';
import { findChannel } from '../../adapters/channel.ts';
import { findByText } from '../../format.ts';
import { usePreferences } from '../../preferences.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { SearchField } from '../../ui/search-field.tsx';
import styles from './connect-dialog.module.css';

/** With fewer, they are faster to find by eye. */
const MIN_TO_SEARCH = 7;

/** The installed adapters that can have a new connection. */
export function ConnectDialog({ adapters, onChoose, onClose }: { adapters: Adapter[]; onChoose: (adapter: Adapter) => void; onClose: () => void }) {
    const { t } = usePreferences();
    const [search, setSearch] = useState('');
    const found = findByText(adapters, search, adapter => `${adapter.name} ${adapter.description ?? ''}`);
    return (
        <Dialog title={t('adapter.choose')} text={t('adapter.choose_text')} onClose={onClose} actions={
            <Link to="/adapters/repository" className={styles.more}><PackageSearch size={18} aria-hidden />{t('adapter.install')}</Link>
        }>
            <div className={styles.body}>
                {adapters.length >= MIN_TO_SEARCH && <div className={styles.search}><SearchField label={t('adapter.search')} value={search} onChange={setSearch} autoFocus /></div>}
                {adapters.length === 0 && <p className={styles.none}>{t('adapter.none_installed')}</p>}
                {adapters.length > 0 && found.length === 0 && <p className={styles.none}>{t('adapter.not_found')}</p>}
                <ul className={styles.list}>
                    {found.map(adapter => {
                        const channel = findChannel([adapter.type ?? 'email']);
                        return (
                            <li key={adapter.identifier}>
                                <button type="button" onClick={() => onChoose(adapter)}>
                                    <AdapterLogo name={adapter.name} channel={channel} />
                                    <span className={styles.text}><strong>{adapter.name}</strong><small>{adapter.description || t(`channel.${channel}`)}</small></span>
                                    <ChevronRight size={18} aria-hidden />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </div>
        </Dialog>
    );
}
