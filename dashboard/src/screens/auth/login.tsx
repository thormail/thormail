import { ArrowLeft, LogIn } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import type { Session } from '../../session/session-store.ts';
import { Button } from '../../ui/button.tsx';
import { Field, PasswordField } from '../../ui/field.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useForm } from '../../ui/use-form.ts';
import { AuthCard } from './auth-card.tsx';
import styles from './auth.module.css';
import { PasskeyButton } from './passkey-button.tsx';
import { isSecondStep, type SignInAnswer } from './sign-in-answer.ts';

/** The code of the app, or a recovery code, after the password. */
function SecondStep({ ticket, onBack }: { ticket: string; onBack: () => void }) {
    const { t, tError } = usePreferences();
    const { api, sessions } = useServices();
    const { error, isBusy, onSubmit } = useForm(async ({ code }) => {
        sessions.open(await api.post<Session>('/api/auth/login/second-step', { ticket, code }));
    });
    return (
        <AuthCard title={t('two_step.title')} text={t('two_step.sign_in_text')}>
            <form className={styles.form} onSubmit={onSubmit}>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                <Field label={t('two_step.code')} help={t('two_step.code_help')} name="code" autoComplete="one-time-code" inputMode="text"
                    maxLength={32} spellCheck={false} data-autofocus autoFocus required />
                <Button type="submit" variant="primary" isBusy={isBusy}><LogIn size={18} aria-hidden />{t('auth.sign_in')}</Button>
                <Button variant="quiet" onClick={onBack}><ArrowLeft size={18} aria-hidden />{t('two_step.back')}</Button>
            </form>
        </AuthCard>
    );
}

export function Login() {
    const { t, tError } = usePreferences();
    const { api, sessions } = useServices();
    const isPasswordNew = (useLocation().state as { isPasswordNew?: boolean } | null)?.isPasswordNew;
    const [ticket, setTicket] = useState<string>();
    const [passkeyError, setPasskeyError] = useState<unknown>();
    const { error, isBusy, onSubmit } = useForm(async ({ email, password }) => {
        const answer = await api.post<SignInAnswer>('/api/auth/login', { email, password });
        if (isSecondStep(answer)) setTicket(answer.ticket);
        else sessions.open(answer);
    });
    if (ticket) return <SecondStep ticket={ticket} onBack={() => setTicket(undefined)} />;
    const shown = error ?? passkeyError;
    return (
        <AuthCard title="ThorMail" text={t('auth.tagline')}>
            <form className={styles.form} onSubmit={onSubmit}>
                {shown !== undefined && <Notice>{tError(shown)}</Notice>}
                {isPasswordNew && shown === undefined && <p role="status">{t('auth.reset_password_success')}</p>}
                <Field label={t('auth.email')} placeholder={t('auth.email_hint')} name="email" type="email" autoComplete="username webauthn" required />
                <PasswordField label={t('auth.password')} placeholder={t('auth.password_hint')} name="password" autoComplete="current-password" required />
                <Link to="/forgot-password" className={styles.link}>{t('auth.forgot')}</Link>
                <Button type="submit" variant="primary" isBusy={isBusy}><LogIn size={18} aria-hidden />{t('auth.sign_in')}</Button>
                <PasskeyButton onError={setPasskeyError} />
            </form>
        </AuthCard>
    );
}
