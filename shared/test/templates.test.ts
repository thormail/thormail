import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createExampleData, renderTemplate } from '../src/templates.ts';

const data = {
    name: 'Ana', user: { city: 'Cali' }, zero: 0, html: '<b>{{ name }}</b>',
    items: [{ name: 'One', tags: ['a', 'b'] }, { name: 'Two', tags: [] }], list: ['x', null]
};
const CASES: [title: string, template: string, expected: string][] = [
    ['variables', '{{name}} {{ user.city }} {{zero}} [{{missing}}] [{{user.city.more}}]', 'Ana Cali 0 [] []'],
    ['loops, where the item hides the outer variable', '{{#each items}}{{@index}}:{{name}}-{{user.city}} {{/each}}', '0:One-Cali 1:Two-Cali '],
    ['loops of simple values', '{{#each list}}[{{@item}}]{{/each}}', '[x][]'],
    ['nested blocks', '{{#each items}}{{#if tags}}{{#each tags}}{{@item}}{{name}} {{/each}}{{/if}}{{/each}}', 'aOne bOne '],
    ['conditions', '{{#if name}}yes{{/if}}{{#if zero}}no{{/if}}', 'yes'],
    ['values that look like a template', '{{html}}', '<b>{{ name }}</b>'],
    ['things that are not data', '[{{constructor}}][{{__proto__.x}}][{{name.constructor}}]', '[][][]'],
    ['a block without end', 'a {{#if name}}b {{name}}', 'a {{#if name}}b Ana'],
    ['an end without block', 'a{{/if}}b', 'a{{/if}}b']
];
for (const [title, template, expected] of CASES) {
    test(`template: ${title}`, () => assert.equal(renderTemplate(template, data), expected));
}

test('without data the template does not change', () => {
    assert.equal(renderTemplate('{{name}}', undefined), '{{name}}');
    assert.equal(renderTemplate('{{name}}', {}), '{{name}}');
});

test('a hostile template fails fast instead of stopping the process', () => {
    const items = Array.from({ length: 1_000 }, () => ({}));
    const nested = (depth: number, inside: string) => '{{#each items}}'.repeat(depth) + inside + '{{/each}}'.repeat(depth);
    const start = performance.now();
    assert.throws(() => renderTemplate(nested(5, ''), { items }), /too many times/);
    assert.throws(() => renderTemplate(nested(2, 'x'.repeat(1_000)), { items }), /too long/);
    assert.throws(() => renderTemplate(nested(2, '{{big}}'), { items, big: 'x'.repeat(1_000_000) }), /too long/);
    assert.throws(() => renderTemplate('{{#if a}}'.repeat(200_000), { a: 1 }), /inside each other/);
    assert.ok(performance.now() - start < 3_000);
});

test('a large but normal template works', () => {
    const items = Array.from({ length: 20_000 }, (_, index) => ({ index }));
    assert.equal(renderTemplate('{{#each items}}<li>{{index}}</li>{{/each}}', { items }).match(/<li>/g)?.length, 20_000);
});

test('the example data fills every part of a template', () => {
    const template = '{{name}} {{#if user}}{{user.city}}{{/if}} {{#each items}}{{@index}} {{title}} {{#each tags}}{{@item}}{{/each}};{{/each}}{{#if vip}}!{{/if}}';
    const example = createExampleData(template);
    const item = { title: 'title', tags: ['1', '1'] };
    assert.deepEqual(JSON.parse(JSON.stringify(example)), { name: 'name', user: { city: 'city' }, items: [item, item], vip: true });
    assert.equal(renderTemplate(template, example), 'name city 0 title 11;1 title 11;!');
});

test('the names of the variables cannot change other objects', () => {
    const example = createExampleData('{{__proto__.polluted}} {{constructor.prototype.polluted}}');
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(renderTemplate('{{__proto__.polluted}}', example), 'polluted');
});
