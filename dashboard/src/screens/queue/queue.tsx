import type { QueueReport } from '@thormail/shared/reports';
import { List, Search, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { toText } from '../../format.ts';
import { MessageDialog } from '../../messages/message-dialog.tsx';
import type { QueuedMessage, StatusGroup } from '../../messages/message.ts';
import { describeStatus } from '../../messages/status.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import { useAccess } from '../../session/access.ts';
import { Button } from '../../ui/button.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Pagination } from '../../ui/pagination.tsx';
import { Select } from '../../ui/select.tsx';
import { useKept } from '../../ui/use-kept.ts';
import { type Filters, formatFilters, parseFilters, RANGES, toQuery } from './filters.ts';
import { MessageTable } from './message-table.tsx';
import { AdapterWarning, countOf, GROUPS, Overview } from './overview.tsx';
import styles from './queue.module.css';

interface MessagePage {
    jobs: QueuedMessage[];
    pagination: { page: number; totalItems: number; totalPages: number; isLimited: boolean };
}

/** The field has the focus when the user came to look for a message. */
function SearchForm({ value, onSearch }: { value: string | undefined; onSearch: (text: string) => void }) {
    const { t } = usePreferences();
    const input = useRef<HTMLInputElement>(null);
    const { state } = useLocation() as { state: { isSearching?: boolean } | null };
    useEffect(() => {
        if (!state?.isSearching) return;
        input.current?.focus({ preventScroll: true });
        input.current?.scrollIntoView({ block: 'center' });
    }, [state]);
    return (
        <form role="search" onSubmit={event => {
            event.preventDefault();
            onSearch(toText(new FormData(event.currentTarget).get('search')));
        }}>
            <input ref={input} key={value} type="search" name="search" defaultValue={value} placeholder={t('queue.search')} aria-label={t('queue.search')} />
            <Button type="submit" variant="quiet" aria-label={t('queue.find')}><Search size={18} /></Button>
        </form>
    );
}

export function Queue() {
    const { t, number } = usePreferences();
    const { api, queries } = useServices();
    const [address, setAddress] = useSearchParams();
    const filters = parseFilters(address);
    const change = (next: Partial<Filters>) => setAddress(formatFilters(filters, next));
    const groupHelp = filters.group && describeStatus(filters.group).help;
    const [opened, setOpened] = useState<QueuedMessage>();
    const [isClearing, setIsClearing] = useState(false);
    const [search, setSearch] = useState('');
    const canClear = useAccess().can('queue.delete');

    const counts = useServerData<QueueReport>('/api/queue/stats', { topics: ['queue'], query: { range: filters.range } });
    const list = useServerData<MessagePage>('/api/queue/jobs', { topics: ['queue'], query: toQuery(filters, search) });
    const data = useKept(list.data);
    const keptCounts = useKept(counts.data);
    // The open message changes while somebody looks at it.
    const current = data?.jobs.find(({ id }) => id === opened?.id) ?? opened;
    const nameOf = (group: StatusGroup) => {
        const { text } = describeStatus(group);
        return text ? t(text) : group;
    };

    return (
        <div className={styles.queue}>
            <div className={styles.tools}>
                <p>{t('queue.text')}</p>
                <Select label={t('queue.range')} value={filters.range} options={RANGES.map(value => ({ value, text: t(`queue.${value}`) }))} onChange={range => change({ range })} />
                {canClear && counts.data !== undefined && counts.data.pending > 0 && <Button variant="danger" onClick={() => setIsClearing(true)}><Trash2 size={16} aria-hidden />{t('queue.clear')}</Button>}
            </div>
            <AdapterWarning />
            <Overview content={{ ...counts, data: keptCounts }} group={filters.group} onChange={group => change({ group })} />
            <section className={styles.list} aria-labelledby="messages" aria-busy={list.data === undefined}>
                <header>
                    <List size={20} aria-hidden />
                    <div className={styles.title}><h2 id="messages">{t('queue.messages')}</h2>{groupHelp && <p>{t(groupHelp)}</p>}</div>
                    <SearchForm value={search} onSearch={text => {
                        setSearch(text.trim());
                        // A new search starts in the first page.
                        if (filters.page > 1) change({});
                    }} />
                    <Select<StatusGroup | ''> label={t('queue.status')} value={filters.group ?? ''} options={[{ value: '', text: t('queue.all') }, ...GROUPS.map(value => ({ value, text: nameOf(value) }))]} onChange={group => change({ group: group || undefined })} />
                </header>
                <Loaded content={{ ...list, data }}>
                    {({ jobs, pagination }) => jobs.length === 0 ? <p className={styles.empty}>{t(search ? 'queue.not_found' : countOf(counts.data, filters.group) ? 'queue.deleted' : 'queue.empty')}</p> : (
                        <>
                            <MessageTable messages={jobs} onOpen={setOpened} />
                            <footer>
                                <p>{t(pagination.isLimited ? 'queue.limited' : 'queue.total', { count: number(pagination.totalItems, { isExact: true }) })}</p>
                                <Pagination page={filters.page} pages={pagination.totalPages} onChange={page => change({ page })} />
                            </footer>
                        </>
                    )}
                </Loaded>
            </section>
            {current && <MessageDialog message={current} onClose={() => setOpened(undefined)} />}
            {isClearing && (
                <Confirm Icon={Trash2} title={t('queue.clear')} text={t('queue.clear_text')} action={t('queue.clear')} onClose={() => setIsClearing(false)}
                    onConfirm={async signal => {
                        // The server works for some seconds each time, because there can be millions.
                        let isFinished = false;
                        while (!isFinished && !signal.aborted) ({ isFinished } = await api.post<{ isFinished: boolean }>('/api/queue/clear'));
                        queries.invalidate(['queue']);
                    }} />
            )}
        </div>
    );
}
