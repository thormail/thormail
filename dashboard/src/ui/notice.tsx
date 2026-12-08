import { CircleAlert, CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './notice.module.css';

/** Says that something failed and what to do, or that it worked. */
export function Notice({ tone = 'bad', children, action }: { tone?: 'bad' | 'good'; children: ReactNode; action?: ReactNode }) {
    const Icon = tone === 'good' ? CircleCheck : CircleAlert;
    return (
        <div role={tone === 'good' ? 'status' : 'alert'} className={styles.notice} data-tone={tone}>
            <Icon size={18} aria-hidden />
            <p>{children}</p>
            {action}
        </div>
    );
}
