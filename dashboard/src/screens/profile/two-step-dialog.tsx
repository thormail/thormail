import { ShieldCheck } from 'lucide-react';
import { useId, useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { CopyButton } from '../../ui/copy-button.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Field } from '../../ui/field.tsx';
import { IconDisc } from '../../ui/icon-disc.tsx';
import { Notice } from '../../ui/notice.tsx';
import { QrCode } from '../../ui/qr-code.tsx';
import { useForm } from '../../ui/use-form.ts';
import styles from './profile.module.css';
import { PasswordDialog } from './password-dialog.tsx';
import { RecoveryCodes } from './recovery-codes.tsx';

/** Turns on the second step: scan the code with an app, write one of its codes, and keep the recovery codes. */
export function TwoStepDialog({ onChanged, onClose }: { onChanged: () => void; onClose: () => void }) {
    const { t, tError } = usePreferences();
    const { api } = useServices();
    const formId = useId();
    const [secret, setSecret] = useState<{ secret: string; uri: string }>();
    const [codes, setCodes] = useState<string[]>();
    const { error, isBusy, onSubmit } = useForm(async ({ code }) => {
        setCodes((await api.post<{ recoveryCodes: string[] }>('/api/auth/two-step/on', { code })).recoveryCodes);
        onChanged();
    });

    if (!secret) {
        return (
            <PasswordDialog Icon={ShieldCheck} title={t('two_step.turn_on_title')} text={t('two_step.password_first')} action={t('common.continue')} onClose={onClose}
                onConfirm={async ({ password }) => setSecret(await api.post<{ secret: string; uri: string }>('/api/auth/two-step/start', { password }))} />
        );
    }
    if (codes) {
        return (
            <Dialog title={t('two_step.on_title')} text={t('two_step.on_text')} lead={<IconDisc Icon={ShieldCheck} color="var(--good)" />} onClose={onClose}
                actions={<Button variant="primary" onClick={onClose}>{t('two_step.saved')}</Button>}>
                <RecoveryCodes codes={codes} />
            </Dialog>
        );
    }
    return (
        <Dialog title={t('two_step.turn_on_title')} text={t('two_step.turn_on_text')} lead={<IconDisc Icon={ShieldCheck} color="var(--accent)" />} onClose={onClose}
            actions={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" form={formId} variant="primary" isBusy={isBusy}>{t('two_step.turn_on')}</Button></>}>
            {(
                <form id={formId} className={styles.steps} onSubmit={event => void onSubmit(event)}>
                    <section>
                        <h3>{t('two_step.scan')}</h3>
                        <p>{t('two_step.scan_text')}</p>
                        <div className={styles.scan}>
                            <QrCode text={secret.uri} label={t('two_step.qr')} />
                            <div>
                                <p>{t('two_step.manual')}</p>
                                <div className={styles.row}>
                                    <code className={styles.secret}>{secret.secret.match(/.{1,4}/g)?.join(' ')}</code>
                                    <CopyButton text={secret.secret} />
                                </div>
                            </div>
                        </div>
                    </section>
                    <section>
                        <h3>{t('two_step.confirm')}</h3>
                        {error !== undefined && <Notice>{tError(error)}</Notice>}
                        <div className={styles.code}>
                            <Field label={t('two_step.app_code')} name="code" placeholder="123 456" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength={7} required />
                        </div>
                    </section>
                </form>
            )}
        </Dialog>
    );
}
