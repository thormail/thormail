import { findByText } from '../format.ts';

export interface SelectOption<Value extends string = string> {
    value: Value;
    text: string;
    /** A short line under the text, to tell similar options apart. */
    detail?: string | undefined;
}

/** With more options than this, the list has a search box. */
const FILTER_FROM = 10;

export const hasFilter = (count: number): boolean => count > FILTER_FROM;

export const filterOptions = <Value extends string>(options: readonly SelectOption<Value>[], search: string): SelectOption<Value>[] =>
    findByText([...options], search, ({ text, detail }) => `${text} ${detail ?? ''}`);

/** The option that a key moves to. Undefined for the keys that do not move. */
export function moveActive(index: number, key: string, count: number): number | undefined {
    if (count === 0) return undefined;
    switch (key) {
        case 'ArrowDown': return Math.min(index + 1, count - 1);
        case 'ArrowUp': return Math.max(index - 1, 0);
        case 'Home': return 0;
        case 'End': return count - 1;
        case 'PageDown': return Math.min(index + 10, count - 1);
        case 'PageUp': return Math.max(index - 10, 0);
        default: return undefined;
    }
}

const GAP = 4;
/** Short buttons still open a list that fits its options. */
const MIN_WIDTH_PX = 192;
/** Near the edge of the window, the list keeps room for a few options and scrolls. */
const MIN_HEIGHT_PX = 160;

/** Under the button, as wide as it, or over it when there is no space below. It never leaves the window. */
export function placeList(anchor: { left: number; top: number; width: number; height: number }, height: number, view: { width: number; height: number }) {
    const below = anchor.top + anchor.height + GAP;
    const top = below + height <= view.height - GAP || anchor.top - height - GAP < GAP ? below : anchor.top - height - GAP;
    const width = Math.min(Math.max(anchor.width, MIN_WIDTH_PX), view.width - 2 * GAP);
    const left = Math.max(GAP, Math.min(anchor.left, view.width - width - GAP));
    return { left, top, width, maxHeight: Math.max(MIN_HEIGHT_PX, (top === below ? view.height - below : anchor.top) - 2 * GAP) };
}
