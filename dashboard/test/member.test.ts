import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findMembers, type Member, nameOfPerson } from '../src/members/member.ts';

test('a person without a name has the one of their address', () => {
    assert.deepEqual([nameOfPerson('Ana', 'a@b.c'), nameOfPerson(' ', 'luz@b.c'), nameOfPerson(null, 'luz@b.c')], ['Ana', 'luz', 'luz']);
});

test('a person is found by their name or address', () => {
    const members = [{ email: 'a@shop.com', first_name: 'José' }, { email: 'luz@b.c', first_name: null }] as Member[];
    assert.deepEqual(['jose', 'shop', 'luz', 'null'].map(search => findMembers(members, search).length), [1, 1, 1, 0]);
});
