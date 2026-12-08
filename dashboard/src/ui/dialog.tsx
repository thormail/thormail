import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { usePreferences } from '../preferences.tsx';
import { Button } from './button.tsx';
import styles from './dialog.module.css';

interface DialogProps {
    title: string;
    text?: string;
    onClose: () => void;
    /** For documents and drawings. */
    isWide?: boolean;
    /** For one question: everything is in the centre. */
    isSmall?: boolean;
    /** The content changes, and the header and the buttons must stay in their place. */
    isSteady?: boolean;
    /** What goes before the title. */
    lead?: ReactNode;
    /** What goes at the end of the header. */
    aside?: ReactNode;
    children?: ReactNode;
    /** The buttons at the end. */
    actions?: ReactNode;
}

/**
 * It is open while it exists. The browser keeps the focus inside and closes it with Escape.
 * `data-autofocus` marks the field where the user starts to write.
 */
export function Dialog({ title, text, onClose, isWide = false, isSmall = false, isSteady = false, lead, aside, children, actions }: DialogProps) {
    const { t } = usePreferences();
    const titleId = useId();
    const dialog = useRef<HTMLDialogElement>(null);
    const isPressOutside = useRef(false);
    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        // Otherwise the browser chooses the close button, and it looks selected.
        (element?.querySelector<HTMLElement>('[data-autofocus]') ?? element)?.focus();
        return () => element?.close();
    }, []);
    return (
        <dialog ref={dialog} tabIndex={-1} className={styles.dialog} data-wide={isWide || undefined} data-small={isSmall || undefined} data-steady={isSteady || undefined} aria-labelledby={titleId}
            onCancel={event => {
                event.preventDefault();
                // A dialog can open another one, and only the last one closes.
                if (event.target === event.currentTarget) onClose();
            }}
            // To select the text of a field, somebody can press in it and release outside. That does not close it.
            onPointerDown={event => { isPressOutside.current = event.target === event.currentTarget; }}
            onClick={event => { if (isPressOutside.current && event.target === event.currentTarget) onClose(); }}>
            <div className={styles.content}>
                <header>
                    {lead}
                    <div className={styles.title}><h2 id={titleId}>{title}</h2>{text && <p>{text}</p>}</div>
                    {aside}
                    <Button variant="quiet" className={styles.close} onClick={onClose} aria-label={t('common.close')}><X size={20} /></Button>
                </header>
                {children && <div className={styles.body}>{children}</div>}
                {actions && <footer>{actions}</footer>}
            </div>
        </dialog>
    );
}
