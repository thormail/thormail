import type { ChannelName } from '@thormail/shared/alert-settings';
import { useId, useState } from 'react';
import { ALERT_CHANNELS, type Channel, readChannel } from '../../alerts/alert-settings.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Field, PasswordField, SelectField, TextAreaField } from '../../ui/field.tsx';
import { Notice } from '../../ui/notice.tsx';
import { useForm } from '../../ui/use-form.ts';
import styles from './settings.module.css';

interface ChannelDialogProps {
    name: ChannelName;
    channel: Channel;
    onSave: (channel: Channel) => Promise<void>;
    onClose: () => void;
}

/** The connection with one service. It can be tried with a real alert before it is saved. */
export function ChannelDialog({ name, channel, onSave, onClose }: ChannelDialogProps) {
    const { t, tError } = usePreferences();
    const { api } = useServices();
    const formId = useId();
    const [isTested, setIsTested] = useState(false);
    const { name: title, required, fields } = ALERT_CHANNELS[name];
    const { error, isBusy, onSubmit } = useForm(async values => {
        setIsTested(false);
        const config = { ...readChannel(name, values), enabled: values.action !== 'disconnect' };
        if (values.action === 'test') {
            await api.post('/api/notifications/test', { channel: name, config });
            setIsTested(true);
            return;
        }
        await onSave(config);
        onClose();
    });
    const submit = (action: string) => ({ type: 'submit', form: formId, name: 'action', value: action, isBusy } as const);
    return (
        <Dialog title={title} text={t(`alert_channel.${name}`)} onClose={onClose} actions={
            <>
                {channel.enabled && <Button {...submit('disconnect')} variant="danger" formNoValidate>{t('alert.disconnect')}</Button>}
                <Button {...submit('test')} className={styles.second}>{t('alert.test')}</Button>
                <Button {...submit('save')} variant="primary">{t(channel.enabled ? 'common.save' : 'alert.connect')}</Button>
            </>
        }>
            <form id={formId} className={styles.form} onSubmit={event => void onSubmit(event)}>
                {fields.map((field, index) => {
                    const value = channel[field.name];
                    const control = { label: t(`alert_field.${field.name}`), name: field.name, required: index < required };
                    if (field.type === 'choice') return <SelectField key={field.name} {...control} defaultValue={String(value)} options={field.options.map(option => ({ value: option, text: option }))} />;
                    if (field.type === 'object') return <TextAreaField key={field.name} {...control} help={t('alert.headers_help')} rows={3} defaultValue={JSON.stringify(value, null, 2)} />;
                    const Control = field.type === 'secret' ? PasswordField : Field;
                    return <Control key={field.name} {...control} defaultValue={String(value ?? '')} autoComplete="off" />;
                })}
                {error !== undefined && <Notice>{error instanceof SyntaxError ? t('alert.wrong_headers') : tError(error)}</Notice>}
                {isTested && <Notice tone="good">{t('alert.tested')}</Notice>}
            </form>
        </Dialog>
    );
}
