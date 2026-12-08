import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { usePreferences } from '../preferences.tsx';
import { Button } from './button.tsx';

const CONFIRMATION_MS = 2_000;

async function copy(text: string, place: Element): Promise<boolean> {
    // Browsers only have the clipboard with HTTPS, and many installations are in a local network without it.
    if (window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => false);
    const field = document.createElement('textarea');
    field.value = text;
    // Inside of an open dialog, the rest of the page cannot have the focus.
    place.append(field);
    field.select();
    const isDone = document.execCommand('copy');
    field.remove();
    return isDone;
}

export function CopyButton({ text }: { text: string }) {
    const { t } = usePreferences();
    const [isCopied, setIsCopied] = useState(false);
    useEffect(() => {
        if (!isCopied) return;
        const timer = setTimeout(() => setIsCopied(false), CONFIRMATION_MS);
        return () => clearTimeout(timer);
    }, [isCopied]);
    const label = t(isCopied ? 'common.copied' : 'common.copy');
    return (
        <Button variant="quiet" aria-label={label} title={label} onClick={({ currentTarget }) => void copy(text, currentTarget.parentElement ?? document.body).then(setIsCopied)}>
            {isCopied ? <Check size={18} /> : <Copy size={18} />}
        </Button>
    );
}
