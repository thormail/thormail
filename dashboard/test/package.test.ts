import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChannel } from '../src/adapters/channel.ts';
import { findPackages, type InstalledPackage, joinPackages, packageState, type PublishedPackage, rateScore, toWebAddress } from '../src/adapters/package.ts';

const published = (name: string, change: Partial<PublishedPackage> = {}): PublishedPackage =>
    ({ name: `thormail-adapter-${name}`, version: '2.0.0', description: `Sends with ${name}`, author: 'A', keywords: [], links: {}, downloads: 0, isVerified: true, ...change });
const installed = (name: string, change: Partial<InstalledPackage> = {}): InstalledPackage =>
    ({ packageName: `thormail-adapter-${name}`, version: '1.0.0', metadata: { name: name.toUpperCase() }, author: 'A', isVerified: false, updateAvailable: false, status: 'active', healthStatus: null, ...change });

test('the installed ones go first, also without the registry', () => {
    const packages = joinPackages([installed('smtp'), installed('private')], [published('chat', { downloads: 5 }), published('generic-rest', { downloads: 9 }), published('smtp')]);
    assert.deepEqual(packages.map(({ title }) => title), ['PRIVATE', 'SMTP', 'Generic rest', 'Chat']);
    assert.equal(joinPackages([installed('smtp')], []).length, 1);
    assert.deepEqual(findPackages(packages, 'rest generic').map(({ title }) => title), ['Generic rest']);
});

test('the state says what the user can do', () => {
    const stateOf = (change: Partial<InstalledPackage>) => packageState(joinPackages([installed('x', change)], [])[0]!);
    assert.deepEqual([{}, { updateAvailable: true }, { status: 'corrupted', updateAvailable: true }, { status: 'uninstalled' }].map(stateOf), ['installed', 'update', 'broken', 'available']);
    assert.equal(packageState(joinPackages([], [published('x')])[0]!), 'available');
    assert.deepEqual([100, 80, 79, 50, 49].map(rateScore), ['good', 'good', 'warning', 'warning', 'bad']);
});

test('an address of a package is only a link when it is of the web', () => {
    assert.equal(toWebAddress('git+https://github.com/a/b.git'), 'https://github.com/a/b');
    for (const wrong of ['javascript:alert(1)', 'data:text/html,x', 'git://x/y', '', undefined]) assert.equal(toWebAddress(wrong), undefined);
});

test('the name is written as in its description', () => {
    const titleOf = (name: string, description: string) => joinPackages([], [published(name, { description })])[0]?.title;
    assert.equal(titleOf('ses', 'Amazon SES adapter'), 'SES');
    assert.equal(titleOf('generic-rest', 'Any REST service'), 'Generic REST');
    assert.equal(titleOf('onesignal', 'OneSignal (push)'), 'OneSignal');
});

test('the channel comes from the words of the author', () => {
    const channels = [['thormail', 'email', 'api'], ['messaging'], ['SMS', 'email'], ['push'], ['rest', 'api'], ['unknown'], []].map(findChannel);
    assert.deepEqual(channels, ['email', 'chat', 'sms', 'push', 'api', 'email', 'email']);
});
