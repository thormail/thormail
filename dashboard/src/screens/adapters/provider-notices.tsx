import type { Adapter } from '../../adapters/adapter.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { CopyButton } from '../../ui/copy-button.tsx';
import { Field } from '../../ui/field.tsx';

/** What the user writes in the panel of the provider, so it says what happened after sending. */
export function ProviderNotices({ adapter: { identifier }, workspaceId }: { adapter: Adapter; workspaceId: string }) {
    const { t } = usePreferences();
    const { api } = useServices();
    const values = [[t('adapter.webhook'), api.addressOf(`/api/v1/webhooks/${workspaceId}/${identifier}`)], [t('adapter.identifier'), identifier]] as const;
    return (
        <>
            <p>{t('adapter.notices_text')}</p>
            {values.map(([label, value]) => <Field key={label} label={label} value={value} readOnly action={<CopyButton text={value} />} />)}
        </>
    );
}
