import { useState } from 'react';
import { toText } from '../format.ts';
import { usePreferences } from '../preferences.tsx';
import { useFreshData } from '../services.ts';
import { Code } from '../ui/code.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Loaded } from '../ui/loaded.tsx';
import { Segments } from '../ui/segments.tsx';
import { AttachmentList } from './attachment-list.tsx';
import { attachmentsOf } from './attachments.ts';
import styles from './content-dialog.module.css';
import { MessagePreview } from './message-preview.tsx';
import { fillBody, type MessageContent, type QueuedMessage } from './message.ts';

const VIEWS = ['preview', 'code', 'data'] as const;

type View = typeof VIEWS[number];

function Content({ content, view }: { content: MessageContent; view: View }) {
    const { body, ...data } = content;
    if (view === 'data') return <Code text={JSON.stringify(data, null, 2)} />;
    return view === 'code' ? <Code text={toText(body)} /> : <MessagePreview content={fillBody(content)} />;
}

/** What was sent: as the recipient sees it, its code, and the rest of the data of the request. */
export function ContentDialog({ message: { id, subject }, onClose }: { message: QueuedMessage; onClose: () => void }) {
    const { t } = usePreferences();
    const content = useFreshData<MessageContent>(`/api/queue/jobs/${id}/content`);
    const [chosen, setChosen] = useState<View>('preview');
    // A message made with a template does not have its content.
    const views: readonly View[] = content.data && !toText(content.data.body) ? ['data'] : VIEWS;
    const view = views.includes(chosen) ? chosen : 'data';
    return (
        <Dialog isWide title={subject || t('home.no_subject')} onClose={onClose}
            aside={<Segments label={t('message.view')} value={view} options={views.map(value => ({ value, text: t(`message.${value}`) }))} onChange={setChosen} />}>
            <Loaded content={content}>{data => (
                <div className={styles.content}>
                    <AttachmentList attachments={attachmentsOf(data)} />
                    <Content content={data} view={view} />
                </div>
            )}</Loaded>
        </Dialog>
    );
}
