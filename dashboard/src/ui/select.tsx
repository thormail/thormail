import { Check, ChevronDown, Search } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePreferences } from '../preferences.tsx';
import styles from './select.module.css';
import { filterOptions, hasFilter, moveActive, placeList, type SelectOption } from './select-list.ts';
import { useDismiss } from './use-dismiss.ts';

export type { SelectOption } from './select-list.ts';

interface SelectProps<Value extends string> {
    /** What it chooses. Screen readers say it with the chosen option, also when a visible label shows it. */
    label: string;
    options: readonly SelectOption<Value>[];
    /** Controlled. Without it, the select keeps its own value from `defaultValue`, like a field of a form. */
    value?: Value | undefined;
    defaultValue?: Value | undefined;
    onChange?: ((value: Value) => void) | undefined;
    /** The value goes in the form with this name. */
    name?: string | undefined;
    disabled?: boolean | undefined;
    id?: string | undefined;
    'aria-describedby'?: string | undefined;
    /** Inside the box of a field, which already has the border. */
    isInField?: boolean | undefined;
}

/**
 * A list to choose one option, with the look of the dashboard. The browser's own select is not used anywhere.
 * With more than ten options it has a search box. It follows the listbox pattern of WAI-ARIA for the keyboard.
 */
export function Select<Value extends string>({ label, options, value, defaultValue, onChange, name, disabled, id, isInField = false, ...described }: SelectProps<Value>) {
    const { t } = usePreferences();
    const listId = useId();
    const labelId = `${listId}-label`;
    const valueId = `${listId}-value`;
    const [own, setOwn] = useState(defaultValue ?? options[0]?.value);
    const current = value ?? own;
    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [active, setActive] = useState(0);
    const button = useRef<HTMLButtonElement>(null);
    const box = useRef<HTMLDivElement>(null);
    const list = useRef<HTMLUListElement>(null);
    const searchField = useRef<HTMLInputElement>(null);
    const isFiltered = hasFilter(options.length);
    const shown = isFiltered ? filterOptions(options, search) : [...options];
    const chosen = options.find(option => option.value === current);

    const open = () => {
        if (disabled) return;
        setSearch('');
        setActive(Math.max(0, options.findIndex(option => option.value === current)));
        setIsOpen(true);
    };
    const close = (isBack = true) => {
        // When the page moves, the focus still returns if it was in the list, without moving the page again.
        const wasInside = box.current?.contains(document.activeElement) ?? false;
        setIsOpen(false);
        if (isBack || wasInside) button.current?.focus({ preventScroll: !isBack });
    };
    const choose = (option: SelectOption<Value> | undefined) => {
        if (!option) return;
        setOwn(option.value);
        if (option.value !== current) onChange?.(option.value);
        close();
    };

    useDismiss(isOpen, [button, box], reason => close(reason === 'key'));
    useLayoutEffect(() => {
        if (!isOpen || !box.current || !button.current) return;
        if (!box.current.matches(':popover-open')) box.current.showPopover();
        const place = placeList(button.current.getBoundingClientRect(), box.current.scrollHeight, { width: document.documentElement.clientWidth, height: window.innerHeight });
        Object.assign(box.current.style, { translate: `${place.left}px ${place.top}px`, width: `${place.width}px`, maxHeight: `${place.maxHeight}px` });
    });
    useLayoutEffect(() => {
        if (!isOpen) return;
        (searchField.current ?? list.current)?.focus();
    }, [isOpen]);
    useLayoutEffect(() => {
        list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
    }, [active, isOpen]);
    // The list is placed when it opens: if the page moves under it, it would float away from its button.
    useEffect(() => {
        if (!isOpen) return;
        const stop = new AbortController();
        const onMove = (event: Event) => { if (!box.current?.contains(event.target as Node)) close(false); };
        window.addEventListener('resize', onMove, { signal: stop.signal });
        window.addEventListener('scroll', onMove, { capture: true, passive: true, signal: stop.signal });
        return () => stop.abort();
    }, [isOpen]);

    const onListKey = (event: KeyboardEvent) => {
        // In the search box, Home and End move in the text.
        const isInText = event.target instanceof HTMLInputElement && ['Home', 'End'].includes(event.key);
        const next = isInText ? undefined : moveActive(active, event.key, shown.length);
        if (next !== undefined) {
            event.preventDefault();
            setActive(next);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            choose(shown[active]);
        } else if (event.key === 'Escape') {
            // Only the list closes, not the dialog around it.
            event.preventDefault();
            event.stopPropagation();
            close();
        } else if (event.key === 'Tab') {
            // From the button, the browser moves to the next field, as it would from a select.
            close();
        }
    };
    const optionId = (index: number) => `${listId}-${index}`;

    return (
        <span className={styles.select} data-in-field={isInField || undefined}>
            {name !== undefined && <input type="hidden" name={name} value={current ?? ''} disabled={disabled} />}
            <span id={labelId} className="only-readers">{label}</span>
            <button ref={button} type="button" id={id} className={styles.button} disabled={disabled} aria-labelledby={`${labelId} ${valueId}`}
                aria-haspopup="listbox" aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} {...described}
                onClick={() => isOpen ? close() : open()}
                onKeyDown={event => {
                    if (!isOpen && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
                        event.preventDefault();
                        open();
                    }
                }}>
                <span id={valueId}>{chosen?.text ?? ''}</span>
                <ChevronDown size={16} aria-hidden />
            </button>
            {/* Inside a dialog, the rest of the page cannot get the focus, so the list goes in the dialog. */}
            {isOpen && createPortal(
                <div ref={box} popover="manual" className={styles.box}>
                    {isFiltered && (
                        <label className={styles.search}>
                            <Search size={16} aria-hidden />
                            <input ref={searchField} type="search" value={search} placeholder={t('common.search')} aria-label={t('common.search')}
                                role="combobox" aria-expanded aria-controls={listId} aria-activedescendant={shown.length ? optionId(active) : undefined} aria-autocomplete="list"
                                onChange={event => { setSearch(event.target.value); setActive(0); }} onKeyDown={onListKey} />
                        </label>
                    )}
                    <ul ref={list} id={listId} role="listbox" aria-labelledby={labelId} tabIndex={isFiltered ? undefined : -1}
                        aria-activedescendant={!isFiltered && shown.length ? optionId(active) : undefined} onKeyDown={isFiltered ? undefined : onListKey}>
                        {shown.map((option, index) => (
                            <li key={option.value} id={optionId(index)} role="option" aria-selected={option.value === current} data-active={index === active || undefined}
                                onPointerMove={() => setActive(index)} onClick={() => choose(option)}>
                                <Check size={14} aria-hidden data-hidden={option.value !== current || undefined} />
                                <span>{option.text}</span>
                                {option.detail && <small>{option.detail}</small>}
                            </li>
                        ))}
                        {shown.length === 0 && <li className={styles.empty} role="presentation">{t('common.nothing_found')}</li>}
                    </ul>
                </div>,
                button.current?.closest('dialog') ?? document.body
            )}
        </span>
    );
}
