import { BookOpen, KeyRound, Terminal } from 'lucide-react';
import { useState } from 'react';
import { REPOSITORY_URL } from '../../links.ts';
import { usePreferences } from '../../preferences.tsx';
import { useServerData, useSession } from '../../services.ts';
import { Card } from '../../ui/card.tsx';
import { Columns } from '../../ui/columns.tsx';
import { CopyButton } from '../../ui/copy-button.tsx';
import { Field, PasswordField } from '../../ui/field.tsx';
import { Loaded } from '../../ui/loaded.tsx';
import { Segments } from '../../ui/segments.tsx';
import { Console } from './console.tsx';
import styles from './developers.module.css';

const ENDPOINTS = ['send', 'send-batch'] as const;

/** What an application needs to send messages, and a place to try it. */
export function Developers() {
    const { t } = usePreferences();
    const user = useSession()?.user;
    const workspaceId = user?.workspaceId ?? '';
    const content = useServerData<{ api_key?: string }>(`/api/workspace/${workspaceId}`, { topics: ['settings'] });
    const [endpoint, setEndpoint] = useState<typeof ENDPOINTS[number]>('send');
    const message = { to: user?.email, subject: t('developer.subject'), body: `<p>${t('developer.body')}</p>` };
    const examples = { send: message, 'send-batch': { subject: message.subject, body: '<p>{{name}}</p>', emails: [{ to: user?.email, data: { name: 'Ana' } }, { to: user?.email, data: { name: 'Luis' } }] } };
    return (
        <div className={styles.screen}>
            <Loaded content={content}>
                {({ api_key: key }) => (
                    <>
                        <Card Icon={KeyRound} title={t('developer.access')} subtitle={t(key ? 'developer.access_text' : 'developer.no_key')}>
                            <Columns>
                                <Field label={t('developer.workspace')} value={workspaceId} readOnly action={<CopyButton text={workspaceId} />} />
                                {key && <PasswordField label={t('settings.key')} value={key} readOnly autoComplete="off" action={<CopyButton text={key} />} />}
                            </Columns>
                        </Card>
                        <Card Icon={Terminal} title={t('developer.try')} subtitle={t('developer.try_text')}>
                            <div><Segments label={t('developer.try')} value={endpoint} options={ENDPOINTS.map(value => ({ value, text: t(`developer_endpoint.${value}`) }))} onChange={setEndpoint} /></div>
                            <Console key={endpoint} path={`/v1/${endpoint}`} workspaceId={workspaceId} apiKey={key} example={JSON.stringify(examples[endpoint], null, 2)} />
                        </Card>
                    </>
                )}
            </Loaded>
            <a className={styles.docs} href={REPOSITORY_URL} target="_blank" rel="noreferrer"><BookOpen size={18} aria-hidden />{t('developer.docs')}</a>
        </div>
    );
}
