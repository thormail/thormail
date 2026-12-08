import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { Fingerprint } from 'lucide-react';
import { useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useServices } from '../../services.ts';
import type { Session } from '../../session/session-store.ts';
import { Button } from '../../ui/button.tsx';

/** Signs in with a passkey of this device, without email or password. Only where the server and the browser have them. */
export function PasskeyButton({ onError }: { onError: (error: unknown) => void }) {
    const { t } = usePreferences();
    const { api, sessions } = useServices();
    const { data } = useServerData<{ passkeys: boolean }>('/api/auth/login/methods', { topics: [] });
    const [isBusy, setIsBusy] = useState(false);
    if (!data?.passkeys || !browserSupportsWebAuthn()) return null;
    const signIn = async () => {
        setIsBusy(true);
        onError(undefined);
        try {
            const { challengeId, options } = await api.post<{ challengeId: string; options: Parameters<typeof startAuthentication>[0]['optionsJSON'] }>('/api/auth/login/passkey/options');
            const response = await startAuthentication({ optionsJSON: options });
            sessions.open(await api.post<Session>('/api/auth/login/passkey', { challengeId, response }));
        } catch (error) {
            // Closing the window of the browser is not an error.
            if (!(error instanceof Error && error.name === 'NotAllowedError')) onError(error);
        } finally {
            setIsBusy(false);
        }
    };
    return <Button isBusy={isBusy} onClick={() => void signIn()}><Fingerprint size={18} aria-hidden />{t('auth.passkey_sign_in')}</Button>;
}
