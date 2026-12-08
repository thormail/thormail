import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const SOURCE = join(import.meta.dirname, '../src');

const filesOf = (folder: string): string[] => readdirSync(folder, { withFileTypes: true })
    .flatMap(entry => entry.isDirectory() ? filesOf(join(folder, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(folder, entry.name)] : []);

test('the dashboard uses its own Select everywhere, never the select of the browser', () => {
    const native = filesOf(SOURCE).filter(file => /<select[\s>]/.test(readFileSync(file, 'utf8')));
    assert.deepEqual(native, []);
});
