import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './disclosure.module.css';

/** What only some people want to read. */
export const Disclosure = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
    <details className={styles.disclosure}>
        <summary><span>{title}</span><ChevronDown size={16} aria-hidden /></summary>
        <div>{children}</div>
    </details>
);
