import { isInTrouble, stateOf, type WorkerNode } from '../../workers/worker.ts';

type Speed = 'slow' | 'medium' | 'fast';

export interface Point {
    x: number;
    y: number;
}

export const DATABASE: Point = { x: 200, y: 165 };
export const BACKEND: Point = { x: 200, y: 38 };
export const DASHBOARD: Point = { x: 275, y: 38 };
const RADIUS = { x: 150, y: 127 };
/** The workers use the circle without its top, where the backend is. */
const FIRST_ANGLE = -0.22 * Math.PI;
const ANGLE = 1.44 * Math.PI;
/** With more workers the circles would touch each other. */
export const MAX_DRAWN = 24;

/** Few steps, because each change of speed starts the animation again. */
export function speedOf(rpm: number): Speed {
    if (rpm >= 600) return 'fast';
    return rpm >= 60 ? 'medium' : 'slow';
}

/** Where each worker goes around the database. */
export function placeWorkers(count: number): Point[] {
    return Array.from({ length: count }, (_, index) => {
        const angle = FIRST_ANGLE + (index + 0.5) / count * ANGLE;
        return { x: DATABASE.x + RADIUS.x * Math.cos(angle), y: DATABASE.y + RADIUS.y * Math.sin(angle) };
    });
}

/** The workers of the drawing, always in the same order. When they do not fit, the ones with problems are never left out. */
export function chooseDrawn(workers: WorkerNode[], latestMs: number): WorkerNode[] {
    const hasProblem = (worker: WorkerNode) => isInTrouble(stateOf(worker, latestMs));
    const byId = (a: WorkerNode, b: WorkerNode) => a.id < b.id ? -1 : 1;
    return workers.toSorted((a, b) => Number(hasProblem(b)) - Number(hasProblem(a)) || byId(a, b)).slice(0, MAX_DRAWN).sort(byId);
}
