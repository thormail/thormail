import { Trash2, Zap } from 'lucide-react';
import { type ReactNode, type SubmitEvent, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AdapterLogo } from '../../adapters/adapter-logo.tsx';
import { type Adapter, nameOf, readCredentials, splitFields } from '../../adapters/adapter.ts';
import { findChannel } from '../../adapters/channel.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServices, useSession } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Confirm } from '../../ui/confirm.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Notice } from '../../ui/notice.tsx';
import { Steps } from '../../ui/steps.tsx';
import { useForm } from '../../ui/use-form.ts';
import { useAccess } from '../../session/access.ts';
import styles from './adapters.module.css';
import { CredentialFields } from './credential-fields.tsx';
import { ProviderNotices } from './provider-notices.tsx';
import { UseFields } from './use-fields.tsx';

interface TestResult {
    success: boolean;
    message?: string;
}

type StepId = 'account' | 'messages' | 'use' | 'notices';

/**
 * A new connection goes step by step, and it is tried before it is saved. A saved one has the same parts, all of them open.
 * The parts are one form: the ones that are not visible keep their values.
 */
export function ConfigurationDialog({ adapter, onClose }: { adapter: Adapter; onClose: () => void }) {
    const { t, tError } = usePreferences();
    const { api, queries } = useServices();
    const user = useSession()?.user;
    const formId = useId();
    const { can } = useAccess();
    const form = useRef<HTMLFormElement>(null);
    const { identifier, name, type, schema, credentials: saved, isConfigured, quotaResetDay } = adapter;
    // Only the owner of the installation receives what is saved. The others keep it, or write all of it again.
    const [isWriting, setIsWriting] = useState(!isConfigured || user?.isOwner === true);
    const [step, setStep] = useState<StepId>('account');
    const [result, setResult] = useState<TestResult>();
    const [isDeleting, setIsDeleting] = useState(false);

    const fields = splitFields(schema);
    const steps = ([
        'account', isWriting && fields.messages.length > 0 && 'messages', 'use', isConfigured && 'notices'
    ] as const).filter(id => id !== false);
    const next = isConfigured ? undefined : steps[steps.indexOf(step) + 1];

    const { error, isBusy, onSubmit } = useForm(async values => {
        setResult(undefined);
        const connection = { identifier, ...isWriting && { credentials: readCredentials(schema, values, saved) } };
        if (values.action !== 'save') {
            const answer = await api.post<TestResult>('/api/workspace/config/test', connection);
            setResult(answer);
            if (values.action === 'test' || !answer.success) return;
        }
        await api.post('/api/workspace/config', {
            ...connection, priority: Number(values.priority), isActive: values.isActive === 'on',
            monthlyQuota: Number(values.monthlyQuota ?? 0), quotaResetDay: Number(values.quotaResetDay ?? quotaResetDay)
        });
        queries.invalidate(['adapters']);
        onClose();
    });

    /** The browser cannot show an error in a part that is not visible, so this goes there first. */
    const findMistake = (place: ParentNode | null | undefined): boolean => {
        const field = place?.querySelector<HTMLInputElement>('input:invalid, select:invalid, textarea:invalid');
        const id = field?.closest<HTMLElement>('[data-step]')?.dataset.step;
        if (!field || !id) return false;
        flushSync(() => setStep(id as StepId));
        field.reportValidity();
        return true;
    };
    const submit = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (findMistake(next ? form.current?.querySelector(`[data-step="${step}"]`) : form.current)) return;
        if (next) setStep(next);
        else void onSubmit(event);
    };

    if (isDeleting) {
        return (
            <Confirm Icon={Trash2} title={t('adapter.delete')} text={t('adapter.delete_text', { name: nameOf(adapter) })} action={t('adapter.delete')} onClose={onClose}
                onConfirm={async () => {
                    await api.delete('/api/workspace/config', { identifier });
                    queries.invalidate(['adapters']);
                }} />
        );
    }

    const contents: Record<StepId, ReactNode> = {
        account: isWriting
            ? <CredentialFields fields={fields.account} saved={saved} isNew={!isConfigured} />
            : <><p>{t('adapter.hidden')}</p><Button onClick={() => setIsWriting(true)}>{t('adapter.replace')}</Button></>,
        messages: <CredentialFields fields={fields.messages} saved={saved} isNew={!isConfigured} />,
        use: <UseFields adapter={adapter} />,
        notices: user?.workspaceId && <ProviderNotices adapter={adapter} workspaceId={user.workspaceId} />
    };
    const buttons = isConfigured ? (
        <>
            {/* Away from the others, so nobody presses it instead of saving. */}
            {can('adapters.delete') && <Button variant="danger" className={styles.first} disabled={isBusy} onClick={() => setIsDeleting(true)}><Trash2 size={16} aria-hidden />{t('adapter.delete')}</Button>}
            {/* Enter presses the first submit button of the form, so the main one goes first and is shown last. */}
            <Button type="submit" form={formId} name="action" value="save" variant="primary" className={styles.main} isBusy={isBusy}>{t('common.save')}</Button>
            <Button type="submit" form={formId} name="action" value="test" disabled={isBusy}><Zap size={16} aria-hidden />{t('adapter.test')}</Button>
        </>
    ) : (
        <>
            {step !== steps[0] && <Button className={styles.first} disabled={isBusy} onClick={() => setStep(steps[steps.indexOf(step) - 1] ?? 'account')}>{t('common.back')}</Button>}
            <Button type="submit" form={formId} name="action" value="connect" variant="primary" className={styles.main} isBusy={isBusy}>{next ? t('common.next') : t(isBusy ? 'adapter.testing' : 'adapter.test_and_connect')}</Button>
            {result?.success === false && !next && <Button type="submit" form={formId} name="action" value="save" disabled={isBusy}>{t('adapter.connect_anyway')}</Button>}
        </>
    );
    return (
        <Dialog isSteady lead={<AdapterLogo name={name} channel={findChannel([type ?? 'email'])} />} title={isConfigured ? nameOf(adapter) : t('adapter.connect', { name })} text={adapter.description} onClose={onClose} actions={
            <>
                <div className={styles.answer}>
                    {error !== undefined && <Notice>{tError(error)}</Notice>}
                    {result && <Notice tone={result.success ? 'good' : 'bad'}>{t(result.success ? 'adapter.test_ok' : 'adapter.test_failed')}{!result.success && result.message && <small>{result.message}</small>}</Notice>}
                </div>
                {buttons}
            </>
        }>
            <form ref={form} id={formId} className={styles.form} noValidate onSubmit={submit} onInput={() => setResult(undefined)}>
                <Steps label={t('adapter.steps')} steps={steps.map(id => ({ id, text: t(`adapter_step.${id}`) }))} value={step} isGuided={!isConfigured} onChange={setStep} />
                {steps.map(id => <section key={id} data-step={id} className={styles.step} hidden={id !== step}>{contents[id]}</section>)}
            </form>
        </Dialog>
    );
}
