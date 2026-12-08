import type { ReactNode } from 'react';
import styles from './columns.module.css';

/** Two equal parts, or one under the other when there is no room. Every screen has the same width, so this keeps the short forms from being too wide. */
export const Columns = ({ children }: { children: ReactNode }) => <div className={styles.columns}>{children}</div>;
