import { Send } from 'lucide-react';
import { useState } from 'react';
import { usePreferences } from '../../preferences.tsx';
import { useServices } from '../../services.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Code } from '../../ui/code.tsx';
import { Columns } from '../../ui/columns.tsx';
import { TextAreaField } from '../../ui/field.tsx';
import { Notice } from '../../ui/notice.tsx';
import { Segments } from '../../ui/segments.tsx';
import styles from './developers.module.css';
import { LANGUAGES, type SnippetLanguage, writeSnippet } from './snippet.ts';

const LANGUAGE_NAMES: Record<SnippetLanguage, string> = { curl: 'cURL', javascript: 'JavaScript', python: 'Python' };
const TIMEOUT_MS = 30_000;

interface ConsoleProps {
    path: string;
    workspaceId: string;
    /** Members do not have it, so they only see the code. */
    apiKey: string | undefined;
    example: string;
}

function formatAnswer(text: string): string {
    try {
        return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
        return text;
    }
}

/** Sends a real request with the key of the workspace, as an application does, and not with the session of the user. */
export function Console({ path, workspaceId, apiKey, example }: ConsoleProps) {
    const { t } = usePreferences();
    const { api } = useServices();
    const [body, setBody] = useState(example);
    const [language, setLanguage] = useState<SnippetLanguage>('curl');
    const [answer, setAnswer] = useState<{ status: number; text: string }>();
    const [isBusy, setIsBusy] = useState(false);
    const address = api.addressOf(path);
    const snippet = writeSnippet(language, { address, workspaceId, body });
    const send = async (key: string) => {
        setIsBusy(true);
        setAnswer(undefined);
        try {
            const response = await fetch(address, {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Workspace-ID': workspaceId, 'X-API-Key': key }, body, signal: AbortSignal.timeout(TIMEOUT_MS)
            });
            const text = await response.text();
            setAnswer({ status: response.status, text: formatAnswer(text) });
        } catch {
            setAnswer({ status: 0, text: t('errors.no_answer') });
        } finally {
            setIsBusy(false);
        }
    };
    return (
        <Columns>
            <div className={styles.part}>
                <TextAreaField label={t('developer.content')} rows={12} spellCheck={false} value={body} onChange={event => setBody(event.target.value)} />
                {apiKey && <Button variant="primary" className={styles.send} isBusy={isBusy} disabled={snippet === undefined} onClick={() => void send(apiKey)}><Send size={16} aria-hidden />{t('developer.send')}</Button>}
                {answer && (
                    <section aria-live="polite">
                        <h3>{t('developer.answer')} {answer.status > 0 && <Badge tone={answer.status < 400 ? 'good' : 'bad'}>{answer.status}</Badge>}</h3>
                        <Code text={answer.text} />
                    </section>
                )}
            </div>
            <section className={styles.part}>
                <header>
                    <h3>{t('developer.code')}</h3>
                    <Segments label={t('developer.code')} value={language} options={LANGUAGES.map(value => ({ value, text: LANGUAGE_NAMES[value] }))} onChange={setLanguage} />
                </header>
                {snippet === undefined ? <Notice>{t('developer.wrong_content')}</Notice> : <Code text={snippet} />}
            </section>
        </Columns>
    );
}
