import assert from 'node:assert/strict';
import { accessOf } from '../src/session/access.ts';
import { test } from 'node:test';
import { canChange, createExample, fillTemplate, findTemplates, foldersOf, STARTER, type Template } from '../src/templates/template.ts';
import { highlightHtml } from '../src/ui/highlight-html.ts';

const template = (id: number, name: string, folder: string | null, scope: Template['scope'] = 'global'): Template =>
    ({ id, name, folder, subject: null, content_html: null, is_active: true, scope, updated_at: '' });

test('the example fills in the subject and the content', () => {
    const draft = { subject: 'Hi {{name}}', content_html: '{{#each items}}{{title}};{{/each}}' };
    assert.deepEqual(fillTemplate(draft, createExample(draft) ?? ''), { subject: 'Hi name', content: 'title;title;' });
    assert.deepEqual(fillTemplate(draft, '{"name":"Ana","items":[]}'), { subject: 'Hi Ana', content: '' });
    assert.equal(createExample({ subject: 'Hi', content_html: null }), '');
});

test('a mistake of the user is not an error of the screen', () => {
    for (const example of ['{', '[]', 'null', '1']) assert.equal(fillTemplate({ subject: '', content_html: '{{a}}' }, example), undefined);
    const deep = { subject: '', content_html: '{{#if a}}'.repeat(30) };
    assert.equal(createExample(deep), undefined);
    assert.equal(fillTemplate(deep, '{"a":1}'), undefined);
});

test('a template is found by its name, folder or ID', () => {
    const list = [template(7, 'Welcome', 'Shop'), template(8, 'Invoice', null, 'workspace'), template(9, 'Bill', 'Admin')];
    assert.deepEqual(foldersOf(list), ['Admin', 'Shop']);
    assert.deepEqual(['welc', 'shop', '8', 'zzz'].map(search => findTemplates(list, search).map(({ id }) => id)), [[7], [7], [8], []]);
    assert.deepEqual([findTemplates(list, '', 'workspace'), findTemplates(list, 'bill', 'global')].map(found => found.map(({ id }) => id)), [[8], [9]]);
});

test('the colours never change the text of the code', () => {
    for (const html of [STARTER, '', '<', '<a', '<a href="x', '<a <b>', '<!-- no end', 'a > b {{x}} {{', '<p class={{c}} data-x=\'1\'/>', '</p', '"<i>"']) {
        assert.equal(highlightHtml(html).map(({ text }) => text).join(''), html);
    }
    assert.deepEqual(highlightHtml('<a href="{{b}}">{{c}}</a>').filter(({ text }) => text.trim()).map(({ kind }) => kind), ['tag', 'name', 'text', 'string', 'tag', 'variable', 'tag', 'tag']);
});

test('only an installation admin changes a global template, and the role decides for the others', () => {
    const admin = accessOf({ permissions: [], isOwner: true });
    const editor = accessOf({ permissions: ['templates.view', 'templates.edit'], isOwner: false });
    assert.deepEqual([admin, editor].map(access => canChange({ scope: 'global' }, access)), [true, false]);
    assert.deepEqual([canChange({ scope: 'workspace' }, editor), canChange({ scope: 'workspace' }, editor, 'delete'), canChange({ scope: 'workspace' }, admin)], [true, false, false]);
});
