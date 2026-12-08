import styles from './code.module.css';
import { CopyButton } from './copy-button.tsx';

export function Code({ text }: { text: string }) {
    return (
        <div className={styles.code}>
            <pre tabIndex={0}>{text}</pre>
            <CopyButton text={text} />
        </div>
    );
}
