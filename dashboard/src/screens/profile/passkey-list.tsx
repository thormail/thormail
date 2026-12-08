import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { Fingerprint, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Field, PasswordField } from '../../ui/field.tsx';
import { IconDisc } from '../../ui/icon-disc.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useForm } from '../../ui/use-form.ts';
import { PasswordDialog } from './password-dialog.tsx';
import styles from './profile.module.css';
import type { SignInMethods } from './sign-in-methods.ts';

type Passkey = NonNullable<SignInMethods['passkeys']>[number];

/** Gives the passkey a name, and then the browser asks for the fingerprint, the face or the PIN of the device. */
function AddPasskeyDialog({ onAdded, onClose }: { onAdded: () => void; onClose: () => void }) {
    const { t, tError } = usePreferences();
    const { api } = useServices();
    const formId = useId();
    const { error, isBusy, onSubmit } = useForm(async ({ name, password }) => {
        const { challengeId, options } = await api.post<{ challengeId: string; options: Parameters<typeof startRegistration>[0]['optionsJSON'] }>('/api/auth/passkeys/options', { password });
        try {
            const response = await startRegistration({ optionsJSON: options });
            await api.post('/api/auth/passkeys', { challengeId, response, name });
        } catch (reason) {
            // Closing the window of the browser is not an error.
            if (reason instanceof Error && reason.name === 'NotAllowedError') return;
            throw reason;
        }
        onAdded();
        onClose();
    });
    return (
        <Dialog isSmall title={t('passkeys.add')} text={t('passkeys.add_text')} lead={<IconDisc Icon={Fingerprint} color="var(--accent)" isLit />} onClose={onClose}
            actions={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" form={formId} variant="primary" isBusy={isBusy}>{t('passkeys.add')}</Button></>}>
            <form id={formId} className={styles.form} onSubmit={event => void onSubmit(event)}>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                <Field label={t('passkeys.name')} name="name" placeholder={t('passkeys.name_hint')} maxLength={100} data-autofocus required />
                <PasswordField label={t('profile.current_password')} name="password" autoComplete="current-password" required />
            </form>
        </Dialog>
    );
}

/** The passkeys of the user, to sign in without a password on each device. */
export function PasskeyList({ passkeys, onChanged }: { passkeys: readonly Passkey[]; onChanged: () => void }) {
    const { t, time } = usePreferences();
    const { api } = useServices();
    const [isAdding, setIsAdding] = useState(false);
    const [deleting, setDeleting] = useState<Passkey>();
    const isSupported = browserSupportsWebAuthn();
    return (
        <div className={styles.passkeys}>
            {passkeys.length > 0 && (
                <ul>
                    {passkeys.map(passkey => (
                        <li key={passkey.id}>
                            <Fingerprint size={18} aria-hidden />
                            <span><strong>{passkey.name}</strong><small>{passkey.lastUsedAt
                                ? t('passkeys.used', { date: time(passkey.lastUsedAt, { dateStyle: 'medium' }) })
                                : t('passkeys.created', { date: time(passkey.createdAt, { dateStyle: 'medium' }) })}</small></span>
                            <Button variant="quiet" onClick={() => setDeleting(passkey)} aria-label={t('passkeys.delete_named', { name: passkey.name })} title={t('passkeys.delete')}><Trash2 size={16} /></Button>
                        </li>
                    ))}
                </ul>
            )}
            {isSupported
                ? <Button onClick={() => setIsAdding(true)}><Plus size={16} aria-hidden />{t('passkeys.add')}</Button>
                : <p className={styles.help}>{t('passkeys.unsupported')}</p>}
            {isAdding && <AddPasskeyDialog onAdded={onChanged} onClose={() => setIsAdding(false)} />}
            {deleting && (
                <PasswordDialog isDangerous Icon={Trash2} title={t('passkeys.delete')} text={t('passkeys.delete_text', { name: deleting.name })} action={t('passkeys.delete')}
                    onClose={() => setDeleting(undefined)}
                    onConfirm={async ({ password }) => {
                        await api.delete(`/api/auth/passkeys/${deleting.id}`, { password });
                        onChanged();
                        setDeleting(undefined);
                    }} />
            )}
        </div>
    );
}
