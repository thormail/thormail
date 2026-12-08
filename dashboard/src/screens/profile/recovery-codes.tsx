import { Download } from 'lucide-react';
import { usePreferences } from '../../preferences.tsx';
import { Button } from '../../ui/button.tsx';
import { CopyButton } from '../../ui/copy-button.tsx';
import styles from './profile.module.css';

/** The recovery codes, shown once: the server keeps only their hash. */
export function RecoveryCodes({ codes }: { codes: readonly string[] }) {
    const { t } = usePreferences();
    const text = codes.join('\n');
    const download = () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([`ThorMail\n\n${text}\n`], { type: 'text/plain' }));
        link.download = 'thormail-recovery-codes.txt';
        link.click();
        URL.revokeObjectURL(link.href);
    };
    return (
        <div className={styles.codes}>
            <p>{t('two_step.codes_text')}</p>
            <ol>{codes.map(code => <li key={code}><code>{code}</code></li>)}</ol>
            <div className={styles.row}>
                <CopyButton text={text} />
                <Button onClick={download}><Download size={16} aria-hidden />{t('two_step.download')}</Button>
            </div>
        </div>
    );
}
