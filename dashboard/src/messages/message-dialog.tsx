import { Eye, Send, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { usePreferences } from '../preferences.tsx';
import { useServerData, useServices } from '../services.ts';
import { Button } from '../ui/button.tsx';
import { Confirm } from '../ui/confirm.tsx';
import { CopyButton } from '../ui/copy-button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Loaded } from '../ui/loaded.tsx';
import { useNow } from '../ui/use-now.ts';
import { ContentDialog } from './content-dialog.tsx';
import styles from './message-dialog.module.css';
import { MessageSteps } from './message-steps.tsx';
import { MessageSummary } from './message-summary.tsx';
import { actionFor, type MessageEvent, type QueuedMessage, stateOf } from './message.ts';
import { measureRun } from './run.ts';

const ACTION_ICONS = { retry: Send, release: Undo2, discard: Trash2 };

/** The whole story of one message: what happened, how long it took, and what can be done. */
export function MessageDialog({ message, onClose }: { message: QueuedMessage; onClose: () => void }) {
    const { t } = usePreferences();
    const { api, queries } = useServices();
    const [isReading, setIsReading] = useState(false);
    const [isConfirming, setIsConfirming] = useState(false);
    const { id, request_id: requestId, to, subject, provider_identifier: adapter } = message;
    const history = useServerData<MessageEvent[]>(`/api/queue/jobs/${id}/logs`, { topics: ['queue'] });
    const events = history.data ?? [];
    const run = history.data && measureRun(message, history.data);
    const status = run?.status ?? message.status;
    const now = useNow(status === 'pending');
    const action = actionFor(status);

    if (isConfirming && action) {
        return (
            <Confirm Icon={ACTION_ICONS[action]} isDangerous={action !== 'retry'} title={t(`message.${action}`)} text={t(`message.${action}_text`)} action={t(`message.${action}`)} onClose={onClose}
                onConfirm={async () => {
                    await api.post(`/api/queue/jobs/${id}/${action}`);
                    queries.invalidate(['queue']);
                }} />
        );
    }
    return (
        <Dialog title={subject || t('home.no_subject')} text={to ?? ''} onClose={onClose}
            actions={
                <>
                    <Button onClick={() => setIsReading(true)}><Eye size={18} aria-hidden />{t('message.see_content')}</Button>
                    {action && <Button variant={action === 'retry' ? 'primary' : 'secondary'} onClick={() => setIsConfirming(true)}>{t(`message.${action}`)}</Button>}
                </>
            }>
            <div className={styles.message}>
                <MessageSummary status={status} state={stateOf({ ...message, status }, now)} adapter={events.findLast(event => event.status === 'success')?.provider_identifier ?? adapter} run={run} events={events} />
                <section><h3>{t('history.title')}</h3><Loaded content={history}>{list => <MessageSteps events={list} />}</Loaded></section>
                <p className={styles.id}>{t('message.id')}<code>{requestId ?? id}</code><CopyButton text={requestId ?? id} /></p>
                {isReading && <ContentDialog message={message} onClose={() => setIsReading(false)} />}
            </div>
        </Dialog>
    );
}
