import type { ButtonHTMLAttributes } from 'react';
import styles from './button.module.css';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'quiet' | 'danger' | 'final';
    isBusy?: boolean;
}

export function Button({ variant = 'secondary', isBusy = false, disabled, type = 'button', className = '', ...props }: ButtonProps) {
    return <button {...props} type={type} disabled={disabled || isBusy} aria-busy={isBusy} className={`${styles.button} ${styles[variant]} ${className}`} />;
}
