import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const ROOT = process.env.REPOSITORY ?? '/repository';
const CODE = /\.tsx?$/;

const listFiles = (folder: string) => readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter(file => CODE.test(file) && !file.includes('node_modules')).map(file => join(folder, file));
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const importsOf = (file: string) => [...read(file).matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(([, path = '']) => path);
const failing = (files: string[], isWrong: (path: string) => boolean) =>
    files.flatMap(file => importsOf(file).filter(isWrong).map(path => `${file}: ${path}`));

test('the shared code has no dependencies', () => {
    assert.deepEqual(failing(listFiles('shared/src'), path => !path.startsWith('.') && !path.startsWith('node:')), []);
    assert.equal(JSON.parse(read('shared/package.json')).dependencies, undefined);
});

test('the parts only meet in the shared code and the database', () => {
    for (const part of ['backend/src', 'worker/src', 'shared/src', 'dashboard/src']) {
        const isOutside = (file: string) => (path: string) => path.startsWith('.') && !join(dirname(file), path).startsWith(`${part}/`);
        assert.deepEqual(listFiles(part).flatMap(file => failing([file], isOutside(file))), []);
    }
});

test('the code of the browser does not use Node.js, also through the shared code', () => {
    const files = listFiles('dashboard/src');
    const shared = new Set(files.flatMap(importsOf).filter(path => path.startsWith('@thormail/shared/')).map(path => `shared/src/${path.slice(17)}.ts`));
    assert.ok(shared.size > 0);
    assert.deepEqual(failing([...files, ...shared], path => path.startsWith('node:')), []);
});

test('the core knows no provider of messages', () => {
    const provider = /sendgrid|mailgun|resend\b|mandrill|onesignal|postmark|nodemailer|aws-sdk|amazonaws/i;
    const files = ['backend/src', 'worker/src', 'shared/src'].flatMap(listFiles);
    assert.deepEqual(files.filter(file => provider.test(read(file))), []);
});

test('nothing asks for a license or calls a server of the project', () => {
    const files = ['backend/src', 'worker/src', 'shared/src', 'dashboard/src', 'dashboard/server'].flatMap(listFiles);
    assert.deepEqual(files.filter(file => /license[_ ]?key|thormail\.io/i.test(read(file))), []);
});

test('each migration has its own number', () => {
    const numbers = readdirSync(join(ROOT, 'backend/database/migrations')).filter(file => file.endsWith('.sql')).map(file => file.slice(0, 3));
    assert.ok(numbers.every(number => /^\d{3}$/.test(number)));
    assert.equal(new Set(numbers).size, numbers.length);
});

test('the shell decides the width of the content, so it is the same in every screen', () => {
    const styles = readdirSync(join(ROOT, 'dashboard/src/screens'), { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.css')).map(file => join('dashboard/src/screens', file));
    assert.ok(styles.length > 0);
    assert.deepEqual(styles.filter(file => /^\.screen \{[^}]*(max-width|margin)/m.test(read(file))), []);
});

test('the colours of the dashboard come from its tokens and are flat', () => {
    // The `.ts` files are not read: the only colours there are of the email template, which is HTML for the recipients.
    const styles = readdirSync(join(ROOT, 'dashboard/src'), { recursive: true, encoding: 'utf8' }).filter(file => /\.(css|tsx)$/.test(file) && !file.endsWith('tokens.css')).map(file => join('dashboard/src', file));
    assert.deepEqual(styles.filter(file => /gradient|rgba?\(|hsla?\(|oklch\(|#[0-9a-f]{3,8}\b/i.test(read(file))), []);
});

test('the header of each document is valid YAML, so GitHub shows it as a table', () => {
    const documents = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
        .filter(file => file.endsWith('.md') && !file.includes('node_modules'));
    // A plain value with ": " or a leading quote or bracket is not valid YAML; such a value needs quotes.
    const wrong = documents.flatMap(file => {
        const header = /^---\n([\s\S]*?)\n---/.exec(read(file))?.[1] ?? '';
        return header.split('\n').filter(line => {
            const value = /^[a-z_]+: (.*)$/.exec(line)?.[1] ?? '';
            return !/^["']/.test(value) && (/: | #/.test(value) || /^[[{&*!|>%@`]/.test(value));
        }).map(line => `${file}: ${line}`);
    });
    assert.deepEqual(wrong, []);
});
