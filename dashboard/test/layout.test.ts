import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultLayout, formatLayout, hiddenWidgets, hideWidget, parseLayout, placeWidget, showWidget } from '../src/screens/home/layout.ts';

test('without a valid saved order, everything is in its first place', () => {
    for (const text of [null, '', '{}', 'x', '"a"']) assert.deepEqual(parseLayout(text), defaultLayout(), String(text));
    assert.deepEqual(parseLayout('[null, 3]'), defaultLayout());
});

test('the order of the previous dashboard stays, and the new widgets appear', () => {
    const { left, right } = parseLayout(JSON.stringify([
        { id: 'worker-logs', name: 'Logs', column: 'left', order: 0, visible: true },
        { id: 'delivery-trend', name: 'Delivery Trend', column: 'left', order: 1, visible: true },
        { id: 'quick-actions', name: 'Quick Actions', column: 'left', order: 2, visible: false },
        { id: 'workspaces-stats', name: 'Workspaces Stats', column: 'right', order: 0, visible: true }
    ]));
    assert.deepEqual(left.slice(0, 2), ['worker-logs', 'delivery-trend']);
    assert.ok(left.includes('failure-reasons') && right.includes('hourly-activity'));
    assert.ok(![...left, ...right].includes('quick-actions'));
});

test('what is saved is read the same', () => {
    const layout = hideWidget(placeWidget(defaultLayout(), 'worker-logs', 'left', 1), 'quick-actions');
    assert.deepEqual(parseLayout(formatLayout(layout)), layout);
});

test('a widget moves, hides and returns, and it is never twice', () => {
    const start = defaultLayout();
    const moved = placeWidget(start, 'delivery-trend', 'left', 1);
    assert.deepEqual(moved.left.slice(0, 2), ['health-pulse', 'delivery-trend']);
    assert.equal(moved.left.length, start.left.length);
    const hidden = hideWidget(moved, 'delivery-trend');
    assert.deepEqual(hiddenWidgets(hidden), ['delivery-trend']);
    assert.equal(showWidget(hidden, 'delivery-trend').left.at(-1), 'delivery-trend');
    assert.equal(placeWidget(start, 'delivery-trend', 'left', -1).left[0], 'delivery-trend');
    assert.deepEqual(start, defaultLayout());
});
