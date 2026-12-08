import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateScore, reviewCode } from '../../src/adapters/code-review.ts';

const CASES: [code: string, status: string, name: string][] = [
    ["import nodemailer from 'nodemailer';", 'pass', 'Code'],
    ["const result = /a/.exec('a'); this.constructor.name;", 'pass', 'Code'],
    ["import { exec } from 'node:child_process';", 'fail', 'Runs commands or other processes'],
    ["const run = require(`child_process`);", 'fail', 'Runs commands or other processes'],
    ["await import('worker_threads')", 'fail', 'Runs commands or other processes'],
    ['eval ("1")', 'fail', 'Runs code built from text'],
    ['new Function("return 1")', 'fail', 'Runs code built from text'],
    ["import vm from 'vm';", 'fail', 'Runs code built from text'],
    ["import { readFile } from 'fs/promises';", 'warn', 'Uses local files'],
    ["process['e' + 'nv']", 'warn', 'Reads environment variables'],
    [`const x = '${'A1b2'.repeat(200)}';`, 'warn', 'Has encoded text'],
    ['a '.repeat(3_000), 'warn', 'Has code that a person cannot read']
];
for (const [code, status, name] of CASES) {
    test(`${code.slice(0, 50)} gives ${status}`, () => {
        const [check] = reviewCode([{ path: 'index.js', content: code }]);
        assert.deepEqual([check?.status, check?.name], [status, name]);
    });
}

test('each kind of risk counts once, and the score never says unknown', () => {
    const content = "import 'child_process'; eval('x'); import 'fs'; process.env; import 'net';";
    const checks = reviewCode([{ path: 'a.js', content }, { path: 'b.js', content }]);
    assert.equal(checks.length, 5);
    assert.equal(calculateScore(checks), 10);
    assert.equal(calculateScore([...checks, ...checks]), 1);
});
