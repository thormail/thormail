import { isWholeLimit, MAX_LIMIT, type TriggerName } from '@thormail/shared/alert-settings';
import { useId } from 'react';
import { ALERT_CHANNELS, activeChannels, type AlertSettings, channelsOf, limitsOf, type Trigger } from '../../alerts/alert-settings.ts';
import { usePreferences } from '../../preferences.tsx';
import { Button } from '../../ui/button.tsx';
import { Choices } from '../../ui/choices.tsx';
import { Dialog } from '../../ui/dialog.tsx';
import { Notice } from '../../ui/notice.tsx';
import { NumberField } from '../../ui/number-field.tsx';
import { useForm } from '../../ui/use-form.ts';
import styles from './settings.module.css';

interface TriggerDialogProps {
    name: TriggerName;
    trigger: Trigger;
    settings: AlertSettings;
    onSave: (trigger: Trigger) => Promise<void>;
    onClose: () => void;
}

/** From when something is a problem, and who hears about it. */
export function TriggerDialog({ name, trigger, settings, onSave, onClose }: TriggerDialogProps) {
    const { t, tError } = usePreferences();
    const formId = useId();
    const active = activeChannels(settings);
    const limits = limitsOf(trigger);
    const { error, isBusy, onSubmit } = useForm(async values => {
        const channels = active.filter(channel => values[`channel.${channel}`]);
        // Without a place to go, the alert is off.
        await onSave({ ...trigger, ...Object.fromEntries(limits.map(limit => [limit, Number(values[limit])])), channels, enabled: channels.length > 0 });
        onClose();
    });
    return (
        <Dialog title={t(`alert_trigger.${name}`)} text={t(`alert_text.${name}`)} onClose={onClose} actions={
            <>
                <Button onClick={onClose}>{t('common.cancel')}</Button>
                <Button type="submit" form={formId} variant="primary" isBusy={isBusy}>{t('common.save')}</Button>
            </>
        }>
            <form id={formId} className={styles.form} onSubmit={event => void onSubmit(event)}>
                {limits.map(limit => <NumberField key={limit} label={t(`alert_limit.${limit}`)} name={limit} min={limit === 'spike_multiplier' ? 1 : 0} max={MAX_LIMIT} hasDecimals={!isWholeLimit(limit)} defaultValue={Number(trigger[limit])} required />)}
                <Choices legend={t('alert.send_to')} name="channel" isMultiple options={active.map(value => ({ value, text: ALERT_CHANNELS[value].name }))} defaultValues={channelsOf(settings, name)} />
                {error !== undefined && <Notice>{tError(error)}</Notice>}
            </form>
        </Dialog>
    );
}
