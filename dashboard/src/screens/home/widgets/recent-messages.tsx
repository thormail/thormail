import { useState } from 'react';
import { LATER_DATE, SHORT_DATE } from '../../../format.ts';
import { MessageDialog } from '../../../messages/message-dialog.tsx';
import { isForLater, type QueuedMessage, stateOf } from '../../../messages/message.ts';
import { describeStatus } from '../../../messages/status.ts';
import { usePreferences } from '../../../preferences.tsx';
import { useNow } from '../../../ui/use-now.ts';
import { MessageLine, MessageList } from './message-list.tsx';

export function RecentMessages({ data: { stats } }: { data: { stats: QueuedMessage[] } }) {
    const { t, time } = usePreferences();
    const now = useNow(stats.some(({ status }) => status === 'pending'));
    const [opened, setOpened] = useState<QueuedMessage>();
    if (stats.length === 0) return <p>{t('home.recent_empty')}</p>;
    return (
        <>
            <MessageList>
                {stats.map(message => {
                    const state = stateOf(message, now);
                    const { text, color } = describeStatus(state);
                    return (
                        <MessageLine key={message.id} title={message.subject || t('home.no_subject')} text={message.to ?? ''} status={text ? t(text) : message.status} color={color}
                            time={isForLater(state) ? time(message.scheduled_at, LATER_DATE) : time(message.created_at, SHORT_DATE)} onOpen={() => setOpened(message)} />
                    );
                })}
            </MessageList>
            {opened && <MessageDialog message={stats.find(({ id }) => id === opened.id) ?? opened} onClose={() => setOpened(undefined)} />}
        </>
    );
}
