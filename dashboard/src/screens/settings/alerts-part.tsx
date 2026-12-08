import type { ChannelName, TriggerName } from '@thormail/shared/alert-settings';
import { BellRing, Clock, Megaphone, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { activeChannels, ALERT_CHANNELS, type AlertSettings, CHANNEL_NAMES, channelsOf, switchTrigger, TRIGGER_NAMES } from '../../alerts/alert-settings.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Card } from '../../ui/card.tsx';
import { FormCard } from '../../ui/form-card.tsx';
import { IconDisc } from '../../ui/icon-disc.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Notice } from '../../ui/notice.tsx';
import { NumberField } from '../../ui/number-field.tsx';
import { Switch } from '../../ui/switch.tsx';
import { ChannelDialog } from './channel-dialog.tsx';
import styles from './settings.module.css';
import { TriggerDialog } from './trigger-dialog.tsx';

function Alerts({ settings }: { settings: AlertSettings }) {
    const { t, tError } = usePreferences();
    const { api, queries } = useServices();
    const [channel, setChannel] = useState<ChannelName>();
    const [trigger, setTrigger] = useState<TriggerName>();
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<unknown>();
    const active = activeChannels(settings);
    const opened = trigger && settings.triggers[trigger];
    /** Sends only what changed, so it does not undo the work of another person. */
    const save = async (change: Partial<{ [Part in keyof AlertSettings]: Partial<AlertSettings[Part]> }>) => {
        await api.put('/api/notifications/config', change);
        queries.invalidate(['settings']);
    };
    const toggle = async (name: TriggerName) => {
        setIsBusy(true);
        setError(undefined);
        try {
            await save({ triggers: { [name]: switchTrigger(settings, name) } });
        } catch (reason) {
            setError(reason);
        } finally {
            setIsBusy(false);
        }
    };
    return (
        <>
            <Card Icon={Megaphone} title={t('alert.where')} subtitle={t('alert.where_text')}>
                <ul className={styles.channels}>
                    {CHANNEL_NAMES.map(name => {
                        const { Icon, name: title } = ALERT_CHANNELS[name];
                        const isOn = settings.channels[name].enabled;
                        return (
                            <li key={name}>
                                <button type="button" onClick={() => setChannel(name)}>
                                    <IconDisc Icon={Icon} color={isOn ? 'var(--good)' : 'var(--neutral)'} /><strong>{title}</strong>
                                    {isOn ? <Badge tone="good">{t('alert.connected')}</Badge> : <span>{t('alert.connect')}</span>}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </Card>
            <Card Icon={BellRing} title={t('alert.what')} subtitle={t(active.length > 0 ? 'alert.what_text' : 'alert.no_channels')}>
                {error !== undefined && <Notice>{tError(error)}</Notice>}
                <ul className={styles.triggers}>
                    {TRIGGER_NAMES.map(name => {
                        const isOn = settings.triggers[name].enabled;
                        const places = channelsOf(settings, name).map(place => ALERT_CHANNELS[place].name).join(', ');
                        return (
                            <li key={name}>
                                <div>
                                    <strong>{t(`alert_trigger.${name}`)}</strong>
                                    <p>{!isOn ? t(`alert_text.${name}`) : places ? t('alert.goes_to', { places }) : t('alert.goes_nowhere')}</p>
                                </div>
                                {isOn && active.length > 0 && <Button variant="quiet" onClick={() => setTrigger(name)} aria-label={t('alert.adjust')} title={t('alert.adjust')}><SlidersHorizontal size={18} /></Button>}
                                <Switch checked={isOn} disabled={isBusy || (!isOn && active.length === 0)} onChange={() => void toggle(name)} aria-label={t(`alert_trigger.${name}`)} />
                            </li>
                        );
                    })}
                </ul>
            </Card>
            <FormCard Icon={Clock} title={t('alert.pause')} subtitle={t('alert.pause_text')} values={settings.global.cooldown_minutes}
                onSave={values => save({ global: { cooldown_minutes: Number(values.minutes) } })}>
                <NumberField label={t('alert.pause_minutes')} name="minutes" min={1} defaultValue={settings.global.cooldown_minutes} required />
            </FormCard>
            {channel && (
                <ChannelDialog name={channel} channel={settings.channels[channel]} onClose={() => setChannel(undefined)}
                    onSave={changed => save({ channels: { [channel]: changed } })} />
            )}
            {trigger && opened && (
                <TriggerDialog name={trigger} trigger={opened} settings={settings} onClose={() => setTrigger(undefined)}
                    onSave={changed => save({ triggers: { [trigger]: changed } })} />
            )}
        </>
    );
}

/** How ThorMail tells somebody that there is a problem. */
export function AlertsPart() {
    const content = useServerData<AlertSettings>('/api/notifications/config', { topics: ['settings'] });
    return <Loaded content={content}>{settings => <Alerts settings={settings} />}</Loaded>;
}
