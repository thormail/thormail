import { useState } from 'react';
import type { Adapter } from '../../adapters/adapter.ts';
import { usePreferences } from '../../preferences.tsx';
import { RangeField, SwitchField } from '../../ui/field.tsx';
import { NumberField } from '../../ui/number-field.tsx';
import styles from './adapters.module.css';

const MAX_PRIORITY = 100;
/** Every month has this day. */
const MAX_RESET_DAY = 28;
const MAX_QUOTA = 2 ** 31 - 1;

/** When ThorMail sends with this adapter, and how much. */
export function UseFields({ adapter: { priority, isActive, isConfigured, monthlyQuota, quotaResetDay } }: { adapter: Adapter }) {
    const { t } = usePreferences();
    const [isLimited, setIsLimited] = useState(monthlyQuota > 0);
    return (
        <>
            <SwitchField label={t('adapter.active')} help={t('adapter.active_help')} name="isActive" defaultChecked={isActive || !isConfigured} />
            <RangeField label={t('adapter.priority')} help={t('adapter.priority_help')} name="priority" min={Math.min(0, priority)} max={Math.max(MAX_PRIORITY, priority)} defaultValue={priority} />
            <SwitchField label={t('adapter.limited')} help={t('adapter.limited_help')} checked={isLimited} onChange={event => setIsLimited(event.target.checked)} />
            {isLimited && (
                <div className={styles.pair}>
                    <NumberField label={t('adapter.quota')} name="monthlyQuota" min={1} max={MAX_QUOTA} defaultValue={monthlyQuota || undefined} required />
                    <NumberField label={t('adapter.reset_day')} help={t('adapter.reset_day_help')} name="quotaResetDay" min={1} max={Math.max(MAX_RESET_DAY, quotaResetDay)} defaultValue={quotaResetDay} required />
                </div>
            )}
        </>
    );
}
