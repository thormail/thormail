import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarize, togglePermission } from '../src/members/permissions.ts';

test('changing a screen needs seeing it, and without seeing it nothing else stays', () => {
    assert.deepEqual(togglePermission([], 'queue', 'edit', true).sort(), ['queue.edit', 'queue.view']);
    assert.deepEqual(togglePermission(['queue.view', 'queue.edit', 'queue.delete', 'home.view'], 'queue', 'view', false), ['home.view']);
    assert.deepEqual(togglePermission(['queue.view', 'queue.edit'], 'queue', 'edit', false), ['queue.view']);
});

test('the summary lists the screens in the order of the menu, with their actions', () => {
    assert.deepEqual(summarize(['templates.view', 'home.view', 'templates.delete']), [
        { section: 'home', actions: ['view'] }, { section: 'templates', actions: ['view', 'delete'] }
    ]);
});
