import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_PERMISSIONS, isPermission, permissionsOf, PRESET_PERMISSIONS } from '../src/permissions.ts';

test('each menu has its permissions, and unknown saved names are ignored', () => {
    assert.ok(ALL_PERMISSIONS.includes('templates.delete') && ALL_PERMISSIONS.includes('roles.edit'));
    assert.deepEqual(permissionsOf(['queue.view', 'old.thing', 'queue.edit']), ['queue.view', 'queue.edit']);
    assert.equal(isPermission('templates.fly'), false);
});

test('the default roles keep what each role of the older versions could do', () => {
    assert.deepEqual(PRESET_PERMISSIONS.admin, ALL_PERMISSIONS, 'the old owner of a workspace');
    assert.ok(!PRESET_PERMISSIONS.manager.some(name => name.startsWith('users.') || name.startsWith('roles.')), 'the old admin did not manage people');
    assert.ok(PRESET_PERMISSIONS.manager.includes('adapters.edit') && PRESET_PERMISSIONS.manager.includes('settings.edit'));
    assert.deepEqual(PRESET_PERMISSIONS.member, ['home.view', 'queue.view', 'queue.edit', 'workers.view', 'developers.view']);
});
