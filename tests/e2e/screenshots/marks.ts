/// <reference lib="dom" />
// The marks are drawn inside the page, so this file also uses the types of the browser.
import type { Locator, Page } from 'playwright-core';

/** One mark over a part of the screen: a numbered badge, a frame around it, and an optional note with an arrow. */
export interface Mark {
    target: Locator;
    /** The number of the step in the text of the guide. */
    step: number;
    note?: string;
    /** Where the note goes, so it does not cover what the reader must see. */
    side?: 'right' | 'left' | 'below' | 'above';
}

interface Placed {
    step: number;
    note: string | undefined;
    side: NonNullable<Mark['side']>;
    box: { x: number; y: number; width: number; height: number };
}

const PADDING = 6;

/**
 * Draws the marks over the page, inside the top layer so they also cover an open dialog, takes the picture and removes
 * them. The marks follow the real elements, so the pictures can be made again when a screen changes.
 */
export async function capture(page: Page, file: string, marks: readonly Mark[]): Promise<void> {
    // Scrolling to one element can move the others, so every box is measured after the last scroll.
    for (const { target } of marks) await target.scrollIntoViewIfNeeded();
    const viewport = page.viewportSize();
    const placed: Placed[] = [];
    for (const { target, step, note, side = 'right' } of marks) {
        const box = await target.boundingBox();
        const fits = box && viewport && box.y >= 0 && box.y + box.height <= viewport.height;
        if (!fits) throw new Error(`Step ${step} of ${file}: its element is not on the screen with the others`);
        placed.push({ step, note, side, box });
    }
    await page.evaluate(({ marks: items, padding }) => {
        const layer = document.createElement('div');
        layer.id = 'guide-marks';
        layer.setAttribute('popover', 'manual');
        layer.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none';
        const colour = '#e5484d';
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', '100%');
        svg.setAttribute('height', '100%');
        svg.style.cssText = 'position:absolute;inset:0;overflow:visible';
        svg.innerHTML = `<defs><marker id="guide-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${colour}"/></marker></defs>`;
        layer.append(svg);
        // The layer is shown first, so each note has its real size when the arrow is measured.
        document.body.append(layer);
        layer.showPopover();
        for (const { step, note, side, box } of items) {
            const frame = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            frame.setAttribute('x', String(box.x - padding));
            frame.setAttribute('y', String(box.y - padding));
            frame.setAttribute('width', String(box.width + 2 * padding));
            frame.setAttribute('height', String(box.height + 2 * padding));
            frame.setAttribute('rx', '10');
            frame.setAttribute('fill', 'none');
            frame.setAttribute('stroke', colour);
            frame.setAttribute('stroke-width', '3');
            svg.append(frame);
            const badge = document.createElement('div');
            badge.textContent = String(step);
            // At the top right corner, because labels start on the left.
            badge.style.cssText = `position:absolute;left:${box.x + box.width + padding - 14}px;top:${box.y - padding - 14}px;width:28px;height:28px;border-radius:50%;background:${colour};color:#fff;font:700 15px/28px system-ui,sans-serif;text-align:center;box-shadow:0 2px 6px rgb(0 0 0/30%)`;
            layer.append(badge);
            if (!note) continue;
            const label = document.createElement('div');
            label.textContent = note;
            label.style.cssText = `position:absolute;max-width:240px;padding:8px 12px;border-radius:8px;background:${colour};color:#fff;font:600 14px/1.35 system-ui,sans-serif;box-shadow:0 4px 12px rgb(0 0 0/25%)`;
            layer.append(label);
            const gap = 56;
            const centreY = box.y + box.height / 2;
            const centreX = box.x + box.width / 2;
            const place = { right: [box.x + box.width + gap, centreY - 18], left: [box.x - gap - 240, centreY - 18], below: [centreX - 60, box.y + box.height + gap], above: [centreX - 60, box.y - gap - 44] }[side];
            label.style.left = `${Math.max(8, Math.min(place[0]!, innerWidth - 248))}px`;
            label.style.top = `${Math.max(8, Math.min(place[1]!, innerHeight - 60))}px`;
            const rect = label.getBoundingClientRect();
            const from = { right: [rect.left, rect.top + rect.height / 2], left: [rect.right, rect.top + rect.height / 2], below: [rect.left + 60, rect.top], above: [rect.left + 60, rect.bottom] }[side];
            const to = { right: [box.x + box.width + padding + 2, centreY], left: [box.x - padding - 2, centreY], below: [centreX, box.y + box.height + padding + 2], above: [centreX, box.y - padding - 2] }[side];
            const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            arrow.setAttribute('x1', String(from[0]));
            arrow.setAttribute('y1', String(from[1]));
            arrow.setAttribute('x2', String(to[0]));
            arrow.setAttribute('y2', String(to[1]));
            arrow.setAttribute('stroke', colour);
            arrow.setAttribute('stroke-width', '3');
            arrow.setAttribute('marker-end', 'url(#guide-arrow)');
            svg.append(arrow);
        }
    }, { marks: placed, padding: PADDING });
    await page.screenshot({ path: file });
    await page.evaluate(() => document.getElementById('guide-marks')?.remove());
}
