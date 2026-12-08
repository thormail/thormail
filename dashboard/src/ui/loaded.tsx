import type { ReactNode } from 'react';
import type { QueryState } from '../data/query-cache.ts';
import { usePreferences } from '../preferences.tsx';
import { Button } from './button.tsx';
import styles from './loaded.module.css';
import { Notice } from './notice.tsx';

export const Loading = () => <div className={styles.loading} role="status" aria-label={usePreferences().t('common.loading')} />;

/** Something that comes from the server, also while it loads and when it fails. */
export function Loaded<Data>({ content: { data, error, retry }, children }: { content: QueryState<Data> & { retry: () => void }; children: (data: Data) => ReactNode }) {
    const { t, tError } = usePreferences();
    return (
        <>
            {error !== undefined && <Notice action={<Button onClick={retry}>{t('common.retry')}</Button>}>{tError(error)}</Notice>}
            {data !== undefined && children(data)}
            {data === undefined && error === undefined && <Loading />}
        </>
    );
}
