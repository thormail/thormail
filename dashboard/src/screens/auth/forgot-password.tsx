import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Field, PasswordField } from '../../ui/field.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useForm } from '../../ui/use-form.ts';
import { useNow } from '../../ui/use-now.ts';
import { AuthCard } from './auth-card.tsx';
import styles from './auth.module.css';

/** A code takes a moment to arrive, and the server allows few in an hour. */
const RESEND_WAIT_MS = 60_000;

/** First the email, and then the code that arrives there with the new password. */
export function ForgotPassword() {
    const { t, tError } = usePreferences();
    const { api } = useServices();
    const navigate = useNavigate();
    const [sentTo, setSentTo] = useState<string>();
    const [sentAt, setSentAt] = useState(0);
    const [isResending, setIsResending] = useState(false);
    const now = useNow(sentTo !== undefined && Date.now() - sentAt < RESEND_WAIT_MS);
    const secondsLeft = Math.ceil((sentAt + RESEND_WAIT_MS - now) / 1000);
    const resend = async () => {
        setIsResending(true);
        try {
            await api.post('/api/auth/forgot-password', { email: sentTo });
            setSentAt(Date.now());
        } finally {
            setIsResending(false);
        }
    };
    const { error, isBusy, onSubmit } = useForm(async values => {
        if (sentTo === undefined) {
            await api.post('/api/auth/forgot-password', { email: values.email });
            setSentTo(values.email);
            setSentAt(Date.now());
            return;
        }
        await api.post('/api/auth/reset-password', { email: sentTo, otp: values.code?.trim(), newPassword: values.password });
        await navigate('/', { state: { isPasswordNew: true } });
    });
    return (
        <AuthCard title={t('auth.recover_title')} text={sentTo === undefined ? t('auth.recover_text') : t('auth.code_text', { email: sentTo })}>
            <form className={styles.form} onSubmit={onSubmit}>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                {sentTo === undefined
                    ? <Field key="email" label={t('auth.email')} placeholder={t('auth.email_hint')} name="email" type="email" autoComplete="username" required />
                    : <>
                        <Field key="code" label={t('auth.code')} name="code" inputMode="numeric" autoComplete="one-time-code" required />
                        <PasswordField label={t('auth.new_password')} help={t('auth.password_rules')} name="password" autoComplete="new-password" minLength={8} required />
                    </>}
                <Button type="submit" variant="primary" isBusy={isBusy}>{t(sentTo === undefined ? 'auth.send_code' : 'auth.save_password')}</Button>
                {sentTo !== undefined && (
                    <Button variant="quiet" isBusy={isResending} disabled={secondsLeft > 0} onClick={() => void resend()}>
                        {secondsLeft > 0 ? t('auth.resend_in', { seconds: secondsLeft }) : t('auth.resend')}
                    </Button>
                )}
                <Link to="/" className={styles.link}>{t('auth.back')}</Link>
            </form>
        </AuthCard>
    );
}
