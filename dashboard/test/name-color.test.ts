import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colorOfName } from '../src/ui/name-color.ts';

test('a name always has the same colour, and different names use all of them', () => {
    assert.equal(colorOfName('Shop'), colorOfName('Shop'));
    const colours = new Set(Array.from({ length: 200 }, (_, index) => colorOfName(`Workspace ${index}`)));
    assert.equal(colours.size, 7);
    assert.match(colorOfName(''), /^var\(--logo-\d\)$/);
});
