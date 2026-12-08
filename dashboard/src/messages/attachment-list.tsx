import { Paperclip } from 'lucide-react';
import { usePreferences } from '../preferences.tsx';
import styles from './attachment-list.module.css';
import type { Attachment } from './attachments.ts';

/** Whether the message carried attachments, and which ones, as the request gave them to the adapter. */
export function AttachmentList({ attachments }: { attachments: Attachment[] }) {
    const { t, number } = usePreferences();
    if (attachments.length === 0) return null;
    return (
        <section className={styles.attachments} aria-label={t('message.attachments')}>
            <h3><Paperclip size={16} aria-hidden />{t('message.attachments_count', { count: number(attachments.length, { isExact: true }) })}</h3>
            <ul>
                {attachments.map(({ name, address, bytes }, index) => (
                    <li key={index}>
                        <strong>{name || t('message.attachment_no_name')}</strong>
                        {address && <a href={address} target="_blank" rel="noopener noreferrer">{address}</a>}
                        {bytes !== undefined && <span className={styles.detail}>{t('message.attachment_inside', { size: number(bytes, { isExact: true }) })}</span>}
                    </li>
                ))}
            </ul>
        </section>
    );
}
