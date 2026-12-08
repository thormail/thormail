import { type KeyboardEvent, type PointerEvent, type ReactNode, type RefCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Fact, Facts } from './facts.tsx';
import { placePopover } from './place.ts';
import styles from './popover.module.css';
import { useDismiss } from './use-dismiss.ts';

/** What the element that opens the popover needs. It can be HTML or a part of a drawing. */
interface Anchor {
    ref: RefCallback<Element>;
    'aria-expanded': boolean;
    'aria-describedby': string | undefined;
    onPointerEnter: (event: PointerEvent) => void;
    onPointerLeave: () => void;
    onClick: () => void;
    onKeyDown: (event: KeyboardEvent) => void;
    onBlur: () => void;
}

/** Closes the popover that is open now. There is never more than one. */
let closeCurrent: (() => void) | undefined;

/**
 * More about something: with the mouse over it, or with a touch, a click or the keyboard, and then it stays open.
 * Only for data that is useful and does not fit: a screen full of them is tiring.
 */
export function Popover({ content, children }: { content: ReactNode; children: (anchor: Anchor) => ReactNode }) {
    const id = useId();
    const [state, setState] = useState<'closed' | 'hover' | 'pinned'>('closed');
    const anchor = useRef<Element>(null);
    const box = useRef<HTMLDivElement>(null);
    const isOpen = state !== 'closed';
    const close = () => setState('closed');
    const toggle = () => setState(state === 'pinned' ? 'closed' : 'pinned');

    useDismiss(isOpen, [anchor, box], close);
    // The content can change while it is open, so its place is calculated each time.
    useLayoutEffect(() => {
        if (!isOpen || !box.current || !anchor.current) return;
        if (!box.current.matches(':popover-open')) box.current.showPopover();
        const { left, top } = placePopover(
            anchor.current.getBoundingClientRect(), box.current.getBoundingClientRect(),
            { width: document.documentElement.clientWidth, height: window.innerHeight }
        );
        box.current.style.translate = `${left}px ${top}px`;
    });
    useLayoutEffect(() => {
        if (!isOpen) return;
        const closeThis = () => setState('closed');
        closeCurrent?.();
        closeCurrent = closeThis;
        return () => { if (closeCurrent === closeThis) closeCurrent = undefined; };
    }, [isOpen]);
    useEffect(() => {
        if (!isOpen) return;
        const onScroll = () => setState('closed');
        window.addEventListener('scroll', onScroll, { capture: true, passive: true });
        return () => window.removeEventListener('scroll', onScroll, { capture: true });
    }, [isOpen]);

    return (
        <>
            {children({
                ref: element => { anchor.current = element; },
                'aria-expanded': isOpen,
                'aria-describedby': isOpen ? id : undefined,
                onPointerEnter: ({ pointerType }) => { if (pointerType === 'mouse' && !isOpen) setState('hover'); },
                onPointerLeave: () => { if (state === 'hover') close(); },
                onClick: toggle,
                onKeyDown: event => {
                    // A button already makes a click with these keys.
                    if (event.currentTarget instanceof HTMLButtonElement || (event.key !== 'Enter' && event.key !== ' ')) return;
                    event.preventDefault();
                    toggle();
                },
                onBlur: close
            })}
            {isOpen && createPortal(<div ref={box} id={id} popover="manual" role="tooltip" className={styles.popover}>{content}</div>, document.body)}
        </>
    );
}

/** The usual content of a popover: what it is, what it means and its numbers. */
export function Explanation({ title, children, facts }: { title: string; children?: ReactNode; facts?: Fact[] }) {
    return (
        <>
            <strong>{title}</strong>
            {children && <p>{children}</p>}
            {facts && <Facts facts={facts} />}
        </>
    );
}
