import { Zap } from 'lucide-react';
import { useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Button } from '../../ui/button.tsx';
import { Field } from '../../ui/field.tsx';
import { Notice } from '../../ui/notice.tsx';

/** The address of the npm registry, which can be tried before it is saved. */
export function RegistryTest({ defaultValue }: { defaultValue: string }) {
    const { t, tError } = usePreferences();
    const { api } = useServices();
    const [address, setAddress] = useState(defaultValue);
    const [isBusy, setIsBusy] = useState(false);
    const [result, setResult] = useState<{ address: string; isGood: boolean; text: string }>();
    const test = async () => {
        setIsBusy(true);
        try {
            const { success, error } = await api.post<{ success: boolean; error?: string }>('/api/settings/test-npm', { npm_registry: address });
            setResult({ address, isGood: success, text: success ? t('settings.registry_works') : t('settings.registry_fails', { error }) });
        } catch (reason) {
            setResult({ address, isGood: false, text: tError(reason) });
        } finally {
            setIsBusy(false);
        }
    };
    return (
        <>
            <Field isOptional label={t('settings.registry_address')} help={t('settings.registry_help')} name="npm_registry" type="url" placeholder="https://registry.npmjs.org" value={address}
                onChange={event => setAddress(event.target.value)}
                action={<Button variant="quiet" isBusy={isBusy} onClick={() => void test()} aria-label={t('settings.try')} title={t('settings.try')}><Zap size={18} /></Button>} />
            {/* A slow answer can arrive when the address is already another one. */}
            {result?.address === address && <Notice tone={result.isGood ? 'good' : 'bad'}>{result.text}</Notice>}
        </>
    );
}
