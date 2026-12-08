import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterOptions, hasFilter, moveActive, placeList } from '../src/ui/select-list.ts';

test('a long list has a search box, which finds by text or detail without accents', () => {
    assert.deepEqual([hasFilter(10), hasFilter(11)], [false, true]);
    const options = [{ value: 'a', text: 'Gestión' }, { value: 'b', text: 'Support', detail: 'Queue only' }];
    assert.deepEqual(filterOptions(options, 'gestion').map(({ value }) => value), ['a']);
    assert.deepEqual(filterOptions(options, 'queue').map(({ value }) => value), ['b']);
    assert.equal(filterOptions(options, '').length, 2);
});

test('the keys move inside the list and never out of it', () => {
    assert.deepEqual(['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].map(key => moveActive(2, key, 5)), [3, 1, 0, 4, 4, 0]);
    assert.equal(moveActive(4, 'ArrowDown', 5), 4);
    assert.equal(moveActive(0, 'Enter', 5), undefined);
    assert.equal(moveActive(0, 'ArrowDown', 0), undefined);
});

test('the list opens under its button, or over it when there is no space below', () => {
    const view = { width: 1000, height: 800 };
    assert.deepEqual(placeList({ left: 100, top: 100, width: 300, height: 40 }, 200, view).top, 144);
    assert.equal(placeList({ left: 100, top: 700, width: 300, height: 40 }, 200, view).top, 496);
    assert.equal(placeList({ left: 900, top: 100, width: 300, height: 40 }, 200, view).left, 696, 'it stays in the window');
});
