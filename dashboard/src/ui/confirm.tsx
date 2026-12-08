import { type LucideIcon, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePreferences } from '../preferences.tsx';
import { Button } from './button.tsx';
import { Dialog } from './dialog.tsx';
import { IconDisc } from './icon-disc.tsx';
import { Notice } from './notice.tsx';

interface ConfirmProps {
    Icon?: LucideIcon;
    /** Something that does not delete or stop anything is not dangerous. */
    isDangerous?: boolean;
    title: string;
    /** What will happen, so nobody has to guess it. */
    text: string;
    /** The same words as the button that opened it. */
    action: string;
    /** The signal says that the user closed it, for an action with several steps. */
    onConfirm: (signal: AbortSignal) => Promise<unknown>;
    onClose: () => void;
}

/** For what cannot be undone, or affects many things. */
export function Confirm({ Icon = TriangleAlert, isDangerous = true, title, text, action, onConfirm, onClose }: ConfirmProps) {
    const { t, tError } = usePreferences();
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState<unknown>();
    const closing = useRef<AbortController>(undefined);
    useEffect(() => () => closing.current?.abort(), []);
    const confirm = async () => {
        const { signal } = closing.current = new AbortController();
        setIsBusy(true);
        try {
            await onConfirm(signal);
            if (!signal.aborted) onClose();
        } catch (reason) {
            setError(reason);
            setIsBusy(false);
        }
    };
    return (
        <Dialog isSmall lead={<IconDisc Icon={Icon} color={isDangerous ? 'var(--bad)' : 'var(--accent)'} isLarge isLit />} title={title} text={text} onClose={onClose} actions={
            <>
                <Button onClick={onClose}>{t('common.cancel')}</Button>
                <Button variant={isDangerous ? 'final' : 'primary'} isBusy={isBusy} onClick={() => void confirm()}>{action}</Button>
            </>
        }>{error !== undefined && <Notice>{tError(error)}</Notice>}</Dialog>
    );
}
