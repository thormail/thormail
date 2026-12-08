import { ImageOff } from 'lucide-react';
import { useState } from 'react';
import { usePreferences } from '../preferences.tsx';
import { Button } from '../ui/button.tsx';
import styles from './message-preview.module.css';
import { hasRemoteContent, isHtml, toSafePage } from './safe-html.ts';

/** The message as its recipient sees it. Nothing in it can run, or tell somebody that it was opened. */
export function MessagePreview({ content }: { content: string }) {
    const { t } = usePreferences();
    const [withImages, setWithImages] = useState(false);
    if (!isHtml(content)) return <p className={styles.text}>{content}</p>;
    return (
        <div className={styles.preview}>
            {!withImages && hasRemoteContent(content) && (
                <div className={styles.images}>
                    <ImageOff size={18} aria-hidden /><p>{t('message.images_blocked')}</p>
                    <Button onClick={() => setWithImages(true)}>{t('message.show_images')}</Button>
                </div>
            )}
            <iframe title={t('message.preview')} sandbox="" referrerPolicy="no-referrer" srcDoc={toSafePage(content, { withImages })} />
        </div>
    );
}
