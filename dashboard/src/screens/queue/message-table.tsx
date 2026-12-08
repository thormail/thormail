import { useAdapterName } from '../../adapters/use-adapters.ts';
import { LATER_DATE, SHORT_DATE } from '../../format.ts';
import { isForLater, type QueuedMessage, stateOf } from '../../messages/message.ts';
import { describeStatus } from '../../messages/status.ts';
import { usePreferences } from '../../preferences.tsx';
import { Dot } from '../../ui/dot.tsx';
import { useNow } from '../../ui/use-now.ts';
import styles from './message-table.module.css';

export function MessageTable({ messages, onOpen }: { messages: QueuedMessage[]; onOpen: (message: QueuedMessage) => void }) {
    const adapterName = useAdapterName();
    const { t, time } = usePreferences();
    const now = useNow(messages.some(({ status }) => status === 'pending'));
    return (
        <table className={styles.table}>
            <thead><tr><th>{t('queue.message')}</th><th>{t('queue.status')}</th><th>{t('message.adapter')}</th><th>{t('message.received')}</th></tr></thead>
            <tbody>
                {messages.map(message => {
                    const state = stateOf(message, now);
                    const { text, color } = describeStatus(state);
                    return (
                        <tr key={message.id} onClick={() => onOpen(message)}>
                            <td><button type="button">{message.subject || t('home.no_subject')}</button><span className={styles.recipient}>{message.to}</span></td>
                            <td>
                                <Dot color={color} />{text ? t(text) : message.status}
                                {isForLater(state) && <time dateTime={message.scheduled_at}>{time(message.scheduled_at, LATER_DATE)}</time>}
                            </td>
                            <td>{message.provider_identifier ? adapterName(message.provider_identifier) : '–'}</td>
                            <td><time dateTime={message.created_at}>{time(message.created_at, SHORT_DATE)}</time></td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}
