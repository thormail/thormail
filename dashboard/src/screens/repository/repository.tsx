import { useState } from 'react';
import { type Channel, CHANNELS } from '../../adapters/channel.ts';
import { findPackages, type InstalledPackage, joinPackages, type Package, packageState, type PublishedPackage } from '../../adapters/package.ts';
import { Shelf } from '../../adapters/product-card.tsx';
import { usePreferences } from '../../preferences.tsx';
import { useServerData } from '../../services.ts';
import { Chips } from '../../ui/chips.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Notice } from '../../ui/notice.tsx';
import { SearchField } from '../../ui/search-field.tsx';
import { PackageDialog } from './package-dialog.tsx';
import styles from './repository.module.css';
import { PackageCard } from './package-card.tsx';

/** The server never sends more. */
const MAX_PACKAGES = 250;

/** The repository of adapters: with which services ThorMail can send, and which ones are already here. */
export function Repository() {
    const { t, tError } = usePreferences();
    const [search, setSearch] = useState('');
    const [channel, setChannel] = useState<Channel>();
    const [openedName, setOpenedName] = useState<string>();
    const installed = useServerData<{ modules: InstalledPackage[] }>('/api/modules/installed', { topics: ['packages'] });
    const published = useServerData<{ results: PublishedPackage[] }>('/api/modules/search', { topics: ['packages'], query: { size: MAX_PACKAGES } });
    return (
        <div className={styles.repository}>
            <header className={styles.cover}>
                <h2>{t('package.cover')}</h2>
                <p>{t('package.cover_text')}</p>
                <SearchField label={t('package.search')} value={search} onChange={setSearch} />
            </header>
            {/* The installed ones work without the registry. */}
            {published.error !== undefined && <Notice>{tError(published.error)}</Notice>}
            <Loaded content={installed}>
                {({ modules }) => {
                    const packages = joinPackages(modules, published.data?.results ?? []);
                    const found = findPackages(packages, search).filter(item => channel === undefined || item.channel === channel);
                    const shelves = Object.entries(Object.groupBy(found, item => packageState(item) === 'available' ? 'available' : 'installed')) as ['available' | 'installed', Package[]][];
                    const opened = packages.find(({ name }) => name === openedName);
                    return (
                        <>
                            <Chips label={t('package.categories')} value={channel} allText={t('package.all')} onChange={setChannel}
                                options={CHANNELS.filter(item => packages.some(({ channel: used }) => used === item.channel))
                                    .map(({ channel: value, Icon }) => ({ value, text: <><Icon size={16} aria-hidden />{t(`channel.${value}`)}</> }))} />
                            {shelves.map(([name, items]) => (
                                <section key={name} aria-label={t(`package.shelf_${name}`)}>
                                    <h2>{t(`package.shelf_${name}`)}</h2>
                                    <Shelf>{items.map(item => <PackageCard key={item.name} item={item} onOpen={() => setOpenedName(item.name)} />)}</Shelf>
                                </section>
                            ))}
                            {found.length === 0 && published.data && <p className={styles.empty}>{t('package.not_found')}</p>}
                            {opened && <PackageDialog item={opened} onClose={() => setOpenedName(undefined)} />}
                        </>
                    );
                }}
            </Loaded>
        </div>
    );
}
