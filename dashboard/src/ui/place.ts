interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
}

const GAP = 8;

/** Puts a popover over its anchor, or under it when there is no space. It never leaves the window. */
export function placePopover(anchor: Box, { width, height }: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number } {
    const centred = anchor.left + anchor.width / 2 - width / 2;
    const above = anchor.top - height - GAP;
    const top = above >= GAP ? above : anchor.top + anchor.height + GAP;
    const inside = (value: number, size: number, limit: number) => Math.max(GAP, Math.min(value, limit - size - GAP));
    return { left: inside(centred, width, view.width), top: inside(top, height, view.height) };
}
