import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findByText, formatElapsed, formatMinutes, formatNumber, formatPercent, readNumber } from '../src/format.ts';

test('a time uses the unit that says something', () => {
    assert.deepEqual([-5, 0, 420, 9_960, 35_400, 59_400, 59_600, 150_000].map(formatElapsed), ['0 s', '0 s', '0.4 s', '10 s', '35 s', '59 s', '1 min', '3 min']);
    assert.deepEqual([0.4, 12, 90, 3_180].map(formatMinutes), ['< 1 min', '12 min', '2 h', '2 d 5 h']);
});

test('a name is found without its accents, with the words in any order', () => {
    const names = ['Facturación México', 'México ventas', 'Soporte'];
    const find = (search: string) => findByText(names, search, name => name);
    assert.deepEqual(find('mexico FACT'), ['Facturación México']);
    assert.deepEqual(find('  '), names);
    assert.deepEqual(find('nada'), []);
});

test('every language writes a comma for the thousands and a point for the decimals', () => {
    for (const language of ['en', 'es'] as const) {
        assert.deepEqual([0.9, 999, 2902, 99_999.5].map(value => formatNumber(language, value)), ['0.9', '999', '2,902', '99,999.5']);
        assert.equal(formatNumber(language, 1_234_567, { isExact: true }), '1,234,567');
        assert.equal(formatNumber(language, 1.23456, { isExact: true }), '1.23456');
        assert.match(formatNumber(language, 1_234_567), /^1\.2\sM$|^1\.2M$/);
        assert.equal(formatPercent(language, 98.76), '98.8%');
    }
    assert.match(formatNumber('es', 2_500_000_000), /^2,500\sM$/);
});

test('a written number is read with or without commas, and never guessed', () => {
    assert.deepEqual(['1500', '1,500', ' 1,234,567.5 ', '0.5'].map(readNumber), [1500, 1500, 1_234_567.5, 0.5]);
    assert.deepEqual(['', '1,5', '1.500,5', '-3', '1e3', 'ten'].map(readNumber), Array(6).fill(undefined));
});
