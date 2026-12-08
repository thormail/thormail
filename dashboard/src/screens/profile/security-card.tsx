import { Fingerprint, KeyRound, LogOut, MonitorSmartphone, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { useFreshData, useServices } from '../../services.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Card } from '../../ui/card.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { PasswordField } from '../../ui/field.tsx';
import { IconDisc } from '../../ui/icon-disc.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { PasskeyList } from './passkey-list.tsx';
import { PasswordDialog } from './password-dialog.tsx';
import styles from './profile.module.css';
import { RecoveryCodes } from './recovery-codes.tsx';
import type { SignInMethods } from './sign-in-methods.ts';
import { TwoStepDialog } from './two-step-dialog.tsx';

type Opened = 'password' | 'two-step' | 'two-step-off' | 'codes' | 'others';

/** One way to protect the account: what it is, its state and what to do. */
function Method({ Icon, title, text, state, children }: { Icon: typeof KeyRound; title: string; text: string; state?: ReactNode; children?: ReactNode }) {
    return (
        <li className={styles.method}>
            <IconDisc Icon={Icon} color="var(--accent)" />
            <div className={styles.methodText}><strong>{title}{state}</strong><p>{text}</p></div>
            <div className={styles.methodActions}>{children}</div>
        </li>
    );
}

/** How the user signs in, and the sessions of their other devices. */
export function SecurityCard() {
    const { t, number } = usePreferences();
    const { api, sessions } = useServices();
    const content = useFreshData<SignInMethods>('/api/auth/sign-in-methods');
    const [opened, setOpened] = useState<Opened>();
    const [codes, setCodes] = useState<string[]>();
    const close = () => setOpened(undefined);
    return (
        <Card Icon={ShieldCheck} title={t('security.title')} subtitle={t('security.subtitle')}>
            <Loaded content={content}>
                {({ twoStep, passkeys }) => (
                    <ul className={styles.methods}>
                        <Method Icon={KeyRound} title={t('auth.password')} text={t('profile.password_text')}>
                            <Button onClick={() => setOpened('password')}>{t('security.change')}</Button>
                        </Method>
                        <Method Icon={ShieldCheck} title={t('two_step.title')} text={twoStep.isOn ? t('two_step.on_state', { count: number(twoStep.recoveryCodesLeft) }) : t('two_step.off_state')}
                            state={<Badge tone={twoStep.isOn ? 'good' : 'neutral'}>{t(twoStep.isOn ? 'security.on' : 'security.off')}</Badge>}>
                            {twoStep.isOn
                                ? <><Button variant="quiet" onClick={() => setOpened('codes')}><RefreshCw size={16} aria-hidden />{t('two_step.new_codes')}</Button>
                                    <Button variant="quiet" onClick={() => setOpened('two-step-off')}><ShieldOff size={16} aria-hidden />{t('two_step.turn_off')}</Button></>
                                : <Button variant="primary" onClick={() => setOpened('two-step')}>{t('two_step.turn_on')}</Button>}
                        </Method>
                        {passkeys && (
                            <Method Icon={Fingerprint} title={t('passkeys.title')} text={t('passkeys.text')}
                                state={passkeys.length > 0 && <Badge tone="good">{number(passkeys.length)}</Badge>}>
                                <PasskeyList passkeys={passkeys} onChanged={content.retry} />
                            </Method>
                        )}
                        <Method Icon={MonitorSmartphone} title={t('security.devices')} text={t('security.devices_text')}>
                            <Button onClick={() => setOpened('others')}><LogOut size={16} aria-hidden />{t('security.end_others')}</Button>
                        </Method>
                    </ul>
                )}
            </Loaded>
            {opened === 'password' && (
                <PasswordDialog Icon={KeyRound} title={t('security.change_password')} text={t('profile.password_text')} action={t('auth.save_password')} onClose={close}
                    onConfirm={async ({ password, newPassword }) => {
                        sessions.update(await api.post<{ token: string }>('/api/auth/change-password', { currentPassword: password, newPassword }));
                        close();
                    }}>
                    <PasswordField label={t('auth.new_password')} help={t('auth.password_rules')} name="newPassword" autoComplete="new-password" minLength={8} maxLength={72} required />
                </PasswordDialog>
            )}
            {opened === 'two-step' && <TwoStepDialog onChanged={content.retry} onClose={close} />}
            {opened === 'two-step-off' && (
                <PasswordDialog isDangerous Icon={ShieldOff} title={t('two_step.turn_off')} text={t('two_step.off_text')} action={t('two_step.turn_off')} onClose={close}
                    onConfirm={async ({ password }) => {
                        await api.post('/api/auth/two-step/off', { password });
                        content.retry();
                        close();
                    }} />
            )}
            {opened === 'codes' && !codes && (
                <PasswordDialog Icon={RefreshCw} title={t('two_step.new_codes')} text={t('two_step.new_codes_text')} action={t('two_step.new_codes')} onClose={close}
                    onConfirm={async ({ password }) => {
                        setCodes((await api.post<{ recoveryCodes: string[] }>('/api/auth/recovery-codes', { password })).recoveryCodes);
                        content.retry();
                    }} />
            )}
            {codes && (
                <Dialog title={t('two_step.new_codes')} onClose={() => { setCodes(undefined); close(); }}
                    actions={<Button variant="primary" onClick={() => { setCodes(undefined); close(); }}>{t('two_step.saved')}</Button>}>
                    <RecoveryCodes codes={codes} />
                </Dialog>
            )}
            {opened === 'others' && (
                <Confirm Icon={LogOut} title={t('security.end_others')} text={t('security.end_others_text')} action={t('security.end_others')} onClose={close}
                    onConfirm={async () => { sessions.update(await api.post<{ token: string }>('/api/auth/sessions/end-others')); }} />
            )}
        </Card>
    );
}
