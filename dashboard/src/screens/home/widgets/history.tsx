import { useState } from 'react';
import { useAdapterName } from '../../../adapters/use-adapters.ts';
import { MessageDialog } from '../../../messages/message-dialog.tsx';
import type { MessageEvent, QueuedMessage } from '../../../messages/message.ts';
import { iconOfEvent } from '../../../messages/event-icons.ts';
import { describeEvent } from '../../../messages/status.ts';
import { usePreferences } from '../../../preferences.tsx';
import { useIsLive, useServerData } from '../../../services.ts';
import { Badge } from '../../../ui/badge.tsx';
import { Dialog } from '../../../ui/dialog.tsx';
import styles from './history.module.css';

interface LogEvent extends MessageEvent {
    queue_id: string | null;
}

/** The history keeps only the ID of the message, so its data comes when somebody opens it. */
function OpenedMessage({ id, onClose }: { id: string; onClose: () => void }) {
    const { data } = useServerData<{ jobs: QueuedMessage[] }>('/api/queue/jobs', { topics: ['queue'], query: { search: id, range: '30d', limit: 1 } });
    const { t } = usePreferences();
    const message = data?.jobs[0];
    if (message) return <MessageDialog message={message} onClose={onClose} />;
    // Older messages are not in the list, or the retention already deleted them.
    return data ? <Dialog title={t('history.gone')} text={t('history.gone_text')} onClose={onClose} /> : null;
}

export function LiveBadge() {
    const { t } = usePreferences();
    const isLive = useIsLive();
    return <Badge tone={isLive ? 'good' : 'neutral'}>{t(isLive ? 'history.live' : 'history.paused')}</Badge>;
}

/** What happens now, one line for each step, as a log. The newest one is first. */
export function History({ data: { logs } }: { data: { logs: LogEvent[] } }) {
    const { t, time } = usePreferences();
    const adapterName = useAdapterName();
    const [opened, setOpened] = useState<string>();
    if (logs.length === 0) return <p>{t('history.empty')}</p>;
    return (
        <>
            <ol className={styles.log} aria-live="off">
                {logs.map(({ id, queue_id: messageId, status, provider_identifier: adapter, to, error, created_at: createdAt }) => {
                    const { text, color } = describeEvent(status);
                    const Icon = iconOfEvent(status);
                    return (
                        <li key={id}>
                            <button type="button" disabled={!messageId} onClick={() => setOpened(messageId ?? undefined)}>
                                <Icon size={16} color={color} aria-hidden />
                                <time dateTime={createdAt}>{time(createdAt, { timeStyle: 'medium' })}</time>
                                <span className={styles.adapter}>{adapter && `[${adapterName(adapter)}]`}</span>
                                <span className={styles.what}>
                                    <span>{to ?? ''}</span>
                                    {error && <span className={styles.error}>{error}</span>}
                                </span>
                                <b style={{ color }}>{text ? t(text) : status}</b>
                            </button>
                        </li>
                    );
                })}
            </ol>
            {opened && <OpenedMessage id={opened} onClose={() => setOpened(undefined)} />}
        </>
    );
}
