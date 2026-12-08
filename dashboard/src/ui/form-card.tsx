import type { LucideIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { usePreferences } from '../preferences.tsx';
import { Button } from './button.tsx';
import { Card } from './card.tsx';
import styles from './form-card.module.css';
import { Notice } from './notice.tsx';
import { useForm } from './use-form.ts';

interface FormCardProps {
    Icon: LucideIcon;
    title: string;
    subtitle?: string;
    /** It says "Save" without it. */
    action?: string;
    /** The values that the server has now. When they change, the fields show them, but never over what the user is writing. */
    values: unknown;
    children: ReactNode;
    /** Without it the fields can only be read, for somebody whose role cannot change them. */
    onSave: ((values: Record<string, string>) => Promise<void>) | undefined;
}

/** A few settings that are saved together. */
export function FormCard({ Icon, title, subtitle, action, values, children, onSave }: FormCardProps) {
    const { t, tError } = usePreferences();
    const [isSaved, setIsSaved] = useState(false);
    const [isWriting, setIsWriting] = useState(false);
    const current = JSON.stringify(values);
    const [shown, setShown] = useState(current);
    if (!isWriting && shown !== current) setShown(current);
    const { error, isBusy, onSubmit } = useForm(async sent => {
        await onSave?.(sent);
        setIsSaved(true);
        setIsWriting(false);
    });
    return (
        <Card Icon={Icon} title={title} {...subtitle && { subtitle }}>
            <form className={styles.form} onSubmit={event => void onSubmit(event)} onInput={() => {
                setIsSaved(false);
                setIsWriting(true);
            }}>
                <fieldset key={shown} className={styles.fields} disabled={!onSave}>{children}</fieldset>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                {onSave && (
                    <footer>
                        {isSaved && !error && <p role="status">{t('common.saved')}</p>}
                        <Button type="submit" variant="primary" isBusy={isBusy}>{action ?? t('common.save')}</Button>
                    </footer>
                )}
            </form>
        </Card>
    );
}
