import type { InputHTMLAttributes } from 'react';
import styles from './switch.module.css';

/** On or off, at once. It needs a name: a label, or `aria-label`. */
export const Switch = (props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role' | 'className'>) => <input {...props} type="checkbox" role="switch" className={styles.switch} />;
