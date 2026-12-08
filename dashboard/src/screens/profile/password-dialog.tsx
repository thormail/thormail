import { type LucideIcon } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { Button } from '../../ui/button.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { PasswordField } from '../../ui/field.tsx';
import { IconDisc } from '../../ui/icon-disc.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useForm } from '../../ui/use-form.ts';
import styles from './profile.module.css';

interface PasswordDialogProps {
    Icon: LucideIcon;
    title: string;
    text: string;
    action: string;
    isDangerous?: boolean;
    /** More fields, such as the new password. */
    children?: ReactNode;
    /** Receives the values of the form, with `password`. */
    onConfirm: (values: Record<string, string>) => Promise<void>;
    onClose: () => void;
}

/** For changes that an open session that somebody else uses must not make: they need the current password. */
export function PasswordDialog({ Icon, title, text, action, isDangerous = false, children, onConfirm, onClose }: PasswordDialogProps) {
    const { t, tError } = usePreferences();
    const formId = useId();
    const { error, isBusy, onSubmit } = useForm(onConfirm);
    return (
        <Dialog isSmall title={title} text={text} lead={<IconDisc Icon={Icon} color={isDangerous ? 'var(--bad)' : 'var(--accent)'} isLit />} onClose={onClose}
            actions={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" form={formId} variant={isDangerous ? 'danger' : 'primary'} isBusy={isBusy}>{action}</Button></>}>
            <form id={formId} className={styles.form} onSubmit={event => void onSubmit(event)}>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                <PasswordField label={t('profile.current_password')} name="password" autoComplete="current-password" data-autofocus required />
                {children}
            </form>
        </Dialog>
    );
}
