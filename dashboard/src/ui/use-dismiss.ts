import { type RefObject, useEffect, useEffectEvent } from 'react';

/** Closes something with the Escape key, or with a touch outside of it. */
export function useDismiss(isOpen: boolean, inside: RefObject<Element | null>[], close: (reason: 'key' | 'outside') => void): void {
    const onPointerDown = useEffectEvent(({ target }: PointerEvent) => {
        if (!inside.some(({ current }) => current?.contains(target as Node))) close('outside');
    });
    const onKeyDown = useEffectEvent(({ key }: KeyboardEvent) => { if (key === 'Escape') close('key'); });
    useEffect(() => {
        if (!isOpen) return;
        const stop = new AbortController();
        document.addEventListener('pointerdown', event => onPointerDown(event), { signal: stop.signal });
        document.addEventListener('keydown', event => onKeyDown(event), { signal: stop.signal });
        return () => stop.abort();
    }, [isOpen]);
}
